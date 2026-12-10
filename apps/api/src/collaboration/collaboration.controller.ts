import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { exhaustMap, takeWhile, timer } from 'rxjs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../common/prisma.service';
import { Actor, ResourcePlanService } from '../resource-plan/resource-plan.service';
import { conflict, planWrite } from './write';
import { actions, replay, reversible } from './replay';

type Request = { user: Actor & { exp?: number } };
// Never send raw snapshots (a project restore can include budget limits).
function summary(value: Prisma.JsonValue | undefined) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const {
    name,
    code,
    startDate,
    endDate,
    assignmentStartDate,
    assignmentEndDate,
    allocationPercent,
    loadProfile,
    year,
    employeeId,
    projectId,
    projects,
    employees,
    assignments,
  } = value;
  return {
    name,
    code,
    startDate,
    endDate,
    assignmentStartDate,
    assignmentEndDate,
    allocationPercent,
    loadProfile,
    year,
    employeeId,
    projectId,
    projects,
    employees,
    assignments: typeof assignments === 'number' ? assignments : undefined,
  };
}

@UseGuards(JwtAuthGuard)
@Controller('collaboration')
export class CollaborationController {
  constructor(
    private readonly db: PrismaService,
    private readonly resources: ResourcePlanService,
  ) {}

  @Sse('events')
  @Header('X-Accel-Buffering', 'no')
  events(@Req() { user }: Request) {
    const { workspaceId, userId } = user;
    let last = -1;
    return timer(0, 1200).pipe(
      exhaustMap(async () => {
        const now = new Date();
        const membership = await this.db.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId } },
          select: { role: true, workspace: { select: { planRevision: true } } },
        });
        if (!membership || membership.role !== user.role || (user.exp && user.exp * 1000 <= Date.now()))
          return { data: { closed: true } };
        const revision = membership.workspace.planRevision;
        const tabs = await this.db.planTab.findMany({
          where: { workspaceId, editingUntil: { gt: now }, expires: { gt: now }, target: { not: null } },
          select: {
            userId: true,
            tabId: true,
            target: true,
            member: { select: { user: { select: { fullName: true } } } },
          },
        });
        const change =
          revision !== last
            ? await this.db.planChange.findFirst({
                where: { workspaceId },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                select: { details: true },
              })
            : null;
        last = revision;
        return {
          data: {
            revision,
            target: (change?.details as Prisma.JsonObject | undefined)?.target,
            edits: tabs.map((t) => ({
              userId: t.userId,
              tabId: t.tabId,
              target: t.target,
              name: t.member.user.fullName,
            })),
          },
        };
      }),
      takeWhile((event) => !event.data.closed, true),
    );
  }

  @Post('edit/:tabId')
  async edit(
    @Req() { user }: Request,
    @Param('tabId', ParseUUIDPipe) tabId: string,
    @Body('target') target: string | null,
  ) {
    if (!['ADMIN', 'EDITOR'].includes(user.role)) throw new ForbiddenException();
    if (target !== null && (typeof target !== 'string' || !/^[pa]:[\w-]{1,100}(:-?\d{1,15})?$/.test(target)))
      throw new BadRequestException();
    const where = { workspaceId: user.workspaceId, userId: user.userId, tabId };
    const data = { target, editingUntil: target ? new Date(Date.now() + 9500) : null };
    await this.db.planTab.updateMany({ where, data });
    return { ok: true };
  }

  @Get('history')
  async history(@Req() { user }: Request) {
    const rows = await this.db.planChange.findMany({
      where: { workspaceId: user.workspaceId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    const authors = await this.db.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.actorUserId))] } },
      select: { id: true, fullName: true },
    });
    const snapshots = rows.flatMap((row) => {
      const data = row.details as Prisma.JsonObject;
      return [summary(data.before), summary(data.after)];
    });
    const employeeIds = snapshots
      .map((item) => item?.employeeId)
      .filter((id): id is string => typeof id === 'string');
    const projectIds = snapshots
      .map((item) => item?.projectId)
      .filter((id): id is string => typeof id === 'string');
    const [employees, projects] = await Promise.all([
      this.db.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, fullName: true } }),
      this.db.project.findMany({
        where: { id: { in: projectIds }, workspaceId: user.workspaceId },
        select: { id: true, code: true },
      }),
    ]);
    return rows.map(({ id, createdAt, actorUserId, operation, details, undone }) => {
      const data = details as Prisma.JsonObject;
      const item = summary(data.after) ?? summary(data.before);
      const subject = [
        projects.find((p) => p.id === item?.projectId)?.code,
        employees.find((e) => e.id === item?.employeeId)?.fullName,
      ]
        .filter(Boolean)
        .join(' · ');
      const own = user.userId === actorUserId && ['ADMIN', 'EDITOR'].includes(user.role);
      return {
        id,
        createdAt,
        subject,
        author: authors.find((u) => u.id === actorUserId)?.fullName ?? '—',
        operation,
        undone,
        before: summary(data.before),
        after: summary(data.after),
        target: data.target,
        canUndo:
          own &&
          !undone &&
          ((reversible.has(operation) && !!data.target) || operation === 'resource.transfer'),
      };
    });
  }

  @Get('actions')
  async actions(@Req() { user }: Request) {
    if (!['ADMIN', 'EDITOR'].includes(user.role)) throw new ForbiddenException();
    return actions(this.db, user);
  }

  @Post('undo/:id')
  async undo(@Req() { user }: Request, @Param('id') id: string, @Query('latest') latest?: string) {
    const where = { id, workspaceId: user.workspaceId, actorUserId: user.userId, undone: false };
    const own = await this.db.planChange.findFirst({ where });
    if (!own) throw new ForbiddenException();
    if (own.operation === 'resource.transfer')
      return this.resources.undo(user, Number((own.details as Prisma.JsonObject).year), id);
    return planWrite(this.db, user, async (tx) => {
      if (latest === 'true' && (await actions(tx, user)).undo !== id) return conflict(null);
      return replay(tx, user, id, false);
    });
  }

  @Post('redo/:id')
  async redo(@Req() { user }: Request, @Param('id') id: string) {
    return planWrite(this.db, user, async (tx) => {
      if ((await actions(tx, user)).redo !== id) return conflict(null);
      return replay(tx, user, id, true);
    });
  }
}
