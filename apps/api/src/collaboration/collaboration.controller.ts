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
  Sse,
  UseGuards,
} from '@nestjs/common';
import { Prisma, Project, ProjectAssignment, ProjectBudgetLimit, ProjectMember } from '@prisma/client';
import { exhaustMap, takeWhile, timer } from 'rxjs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../common/prisma.service';
import { Actor, ResourcePlanService } from '../resource-plan/resource-plan.service';
import { checkVersion, conflict, planWrite, record } from './write';

type Request = { user: Actor & { exp?: number } };
type Snapshot = Project & {
  assignments?: ProjectAssignment[];
  members?: ProjectMember[];
  budgetLimits?: ProjectBudgetLimit[];
};
type Change<T> = { before: T | null; after: T | null; target?: string };
const reversible = new Set([
  'assignment.column',
  'assignment.create',
  'assignment.update',
  'assignment.delete',
  'project.create',
  'project.copy',
  'project.update',
  'project.shift',
  'project.delete',
]);
const json = (v: Prisma.JsonValue) => (v == null ? Prisma.DbNull : (v as Prisma.InputJsonValue));

function assignmentData(a: ProjectAssignment) {
  return {
    projectId: a.projectId,
    employeeId: a.employeeId,
    assignmentStartDate: a.assignmentStartDate,
    assignmentEndDate: a.assignmentEndDate,
    allocationPercent: a.allocationPercent,
    loadProfile: json(a.loadProfile),
    plannedHoursPerDay: a.plannedHoursPerDay,
    roleOnProject: a.roleOnProject,
  };
}
function projectData(p: Snapshot) {
  return {
    code: p.code,
    name: p.name,
    description: p.description,
    status: p.status,
    priority: p.priority,
    startDate: p.startDate,
    endDate: p.endDate,
    links: json(p.links),
    teamTemplateId: p.teamTemplateId,
  };
}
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

  @Post('undo/:id')
  async undo(@Req() { user }: Request, @Param('id') id: string) {
    const where = { id, workspaceId: user.workspaceId, actorUserId: user.userId, undone: false };
    const own = await this.db.planChange.findFirst({ where });
    if (!own) throw new ForbiddenException();
    if (own.operation === 'resource.transfer')
      return this.resources.undo(user, Number((own.details as Prisma.JsonObject).year), id);
    return planWrite(this.db, user, async (tx) => {
      const entry = await tx.planChange.findFirst({ where });
      if (!entry || !reversible.has(entry.operation)) return conflict(null);
      const data = entry.details as unknown as Change<Snapshot>;
      if (!data.target) return conflict(null);
      if (entry.operation.startsWith('assignment.')) {
        const { before, after } = entry.details as unknown as Change<ProjectAssignment>;
        if (after) {
          const row = await tx.projectAssignment.findFirst({
            where: { id: after.id, project: { workspaceId: user.workspaceId } },
          });
          if (!row) return conflict(null);
          checkVersion(row, after.version);
          if (before)
            await tx.projectAssignment.update({
              where: { id: row.id, version: row.version },
              data: assignmentData(before),
            });
          else await tx.projectAssignment.delete({ where: { id: row.id, version: row.version } });
        } else if (before) {
          await tx.project.findFirstOrThrow({
            where: { id: before.projectId, workspaceId: user.workspaceId },
          });
          await tx.projectAssignment.create({ data: { id: before.id, ...assignmentData(before) } });
        }
      } else {
        const { before, after } = data;
        if (after) {
          const row = await tx.project.findFirst({ where: { id: after.id, workspaceId: user.workspaceId } });
          if (!row) return conflict(null);
          checkVersion(row, after.version);
          if (before) {
            await tx.project.update({
              where: { id: row.id, version: row.version },
              data: projectData(before),
            });
            for (const a of before.assignments ?? [])
              await tx.projectAssignment.update({
                where: { id: a.id, projectId: row.id },
                data: assignmentData(a),
              });
          } else await tx.project.delete({ where: { id: row.id, version: row.version } });
        } else if (before) {
          await tx.project.create({
            data: { id: before.id, workspaceId: user.workspaceId, ...projectData(before) },
          });
          for (const a of before.assignments ?? [])
            await tx.projectAssignment.create({ data: { id: a.id, ...assignmentData(a) } });
          if (before.members?.length) await tx.projectMember.createMany({ data: before.members });
          if (before.budgetLimits?.length)
            await tx.projectBudgetLimit.createMany({ data: before.budgetLimits });
        }
      }
      await tx.planChange.update({ where: { id }, data: { undone: true } });
      await record(tx, user, 'undo.' + entry.operation, data.after, data.before, data.target);
      return { saved: true };
    });
  }
}
