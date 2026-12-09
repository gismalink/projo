import { clearRedo, record } from '../collaboration/write';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppRole, Prisma, ProjectAssignment } from '@prisma/client';
import type {
  ResourcePlan,
  ResourcePerson,
  ResourceProject,
  ResourceRow,
  ResourceSalary,
  ResourceTransfer,
} from '@projo/shared';
import { monthlyRubles, sumCosts } from './finance';
import { suggestions } from './balance';
import { PrismaService } from '../common/prisma.service';
import {
  checkMonth,
  checkPercent,
  checkYear,
  dailyLoad,
  DAY,
  employed,
  iso,
  monthStart,
  patchMonths,
  round,
} from './monthly';

export type Actor = { userId: string; workspaceId: string; role: AppRole };
export type Tx = Prisma.TransactionClient;
export function scope(ws: { id: string; companyId: string | null }) {
  return ws.companyId ? { workspace: { companyId: ws.companyId } } : { workspaceId: ws.id };
}
function snapshot(a: ProjectAssignment | null) {
  return a
    ? {
        start: a.assignmentStartDate.toISOString(),
        end: a.assignmentEndDate.toISOString(),
        percent: Number(a.allocationPercent),
        profile: a.loadProfile,
      }
    : null;
}
type ChangeItem = { employeeId: string; before: ReturnType<typeof snapshot>; id: string; after: string; version: number };
type TransferRecord = { year: number; projectId: string; items: ChangeItem[] };

@Injectable()
export class ResourcePlanService {
  constructor(private readonly db: PrismaService) {}

  async transaction<T>(work: (tx: Tx) => Promise<T>) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.db.$transaction(work, { isolationLevel: 'Serializable', timeout: 120_000 });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
        if (error.code === 'P2034' && attempt < 3) continue;
        if (error.code === 'P2034' || error.code === 'P2002')
          throw new ConflictException('План изменился. Обновите данные и повторите действие.');
        throw error;
      }
    }
  }

  async access(tx: Tx, actor: Actor) {
    const member = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: actor.workspaceId, userId: actor.userId } },
      include: { workspace: true },
    });
    if (!member) throw new ForbiddenException();
    const ws = member.workspace;
    const owner = ws.ownerUserId === actor.userId && member.role === 'ADMIN';
    return {
      ws,
      owner,
      editable: member.role === 'ADMIN' || member.role === 'EDITOR',
      financial:
        member.role === 'ADMIN' ||
        member.role === 'FINANCE' ||
        (member.role === 'VIEWER' && ws.viewerFinancials),
    };
  }

  async read(tx: Tx, actor: Actor, year: number, includeDaily = false): Promise<ResourcePlan> {
    checkYear(year);
    const { ws, owner, editable, financial } = await this.access(tx, actor);
    const start = new Date(monthStart(year, 0)),
      end = new Date(monthStart(year, 12) - DAY);
    const overlap = { assignmentStartDate: { lte: end }, assignmentEndDate: { gte: start } };
    const [people, projects, rates, last] = await Promise.all([
      tx.employee.findMany({
        where: scope(ws),
        include: { department: true, role: { select: { name: true } } },
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
      }),
      tx.project.findMany({
        where: {
          workspaceId: ws.id,
          OR: [{ startDate: { lte: end }, endDate: { gte: start } }, { assignments: { some: overlap } }],
        },
        include: { assignments: { where: overlap }, budgetLimits: financial ? { where: { year } } : false },
        orderBy: [{ priority: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      }),
      financial
        ? tx.costRate.findMany({
            where: {
              workspaceId: ws.id,
              employeeId: { not: null },
              amountPerMonth: { not: null },
              validFrom: { lte: end },
              OR: [{ validTo: null }, { validTo: { gte: start } }],
            },
            orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }],
          })
        : [],
      editable
        ? tx.planChange.findFirst({
            where: {
              workspaceId: ws.id,
              actorUserId: actor.userId,
              operation: { in: ['resource.transfer', 'resource.undo'] },
              details: { path: ['year'], equals: year },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          })
        : null,
    ]);
    const histories = new Map<string, ResourceSalary[]>();
    for (const r of rates) {
      const id = r.employeeId!;
      const history = histories.get(id) ?? [];
      history.push({
        from: iso(r.validFrom),
        to: r.validTo ? iso(r.validTo) : null,
        amount: Number(r.amountPerMonth),
        currency: r.currency,
      });
      histories.set(id, history);
    }
    const calendars = new Map<string, { date: Date; salary: number | null }[][]>();
    const employees: ResourcePerson[] = people.map((e) => {
      const salaries = histories.get(e.id) ?? [];
      const months = Array.from({ length: 12 }, (_, m) => {
        const days = [];
        for (let time = monthStart(year, m); time < monthStart(year, m + 1); time += DAY) {
          if (!employed(e, time)) continue;
          const date = new Date(time);
          days.push({ date, salary: financial ? monthlyRubles(salaries, iso(date)) : null });
        }
        return days;
      });
      calendars.set(e.id, months);
      return {
        id: e.id,
        name: e.fullName,
        roleId: e.roleId,
        role: e.role.name,
        departmentId: e.departmentId,
        department: e.department?.name ?? '',
        grade: e.grade ?? '',
        status: e.status,
        hiredOn: e.hiredOn ? iso(e.hiredOn) : null,
        leftOn: e.leftOn ? iso(e.leftOn) : null,
        eligible: months.map((days) => days.length > 0),
        totals: Array(12).fill(0),
        ...(financial ? { salaries } : {}),
      };
    });
    const byId = new Map(employees.map((e) => [e.id, e]));
    const result: ResourceProject[] = projects.map((p) => {
      const rows: ResourceRow[] = [];
      for (const a of p.assignments) {
        const person = byId.get(a.employeeId);
        if (!person) continue;
        const load = dailyLoad(a),
          costs: (number | null)[] = [];
        const daily: Record<string, number[]> = {};
        const months = calendars.get(person.id)!.map((days, m) => {
          let total = 0,
            cost = 0,
            missing = false;
          const count = (monthStart(year, m + 1) - monthStart(year, m)) / DAY;
          for (const d of days) {
            const percent = load(d.date);
            total += percent;
            if (financial && percent > 0) {
              if (d.salary === null) missing = true;
              else cost += (percent * d.salary) / (100 * count);
            }
          }
          if (includeDaily && financial && days.length) {
            const values = days.map((d) => load(d.date));
            if (values.some((v) => v !== values[0]) || values[0] !== round(values[0])) daily[m + 1] = values;
          }
          if (financial) costs.push(missing ? null : round(cost));
          const average = days.length ? round(total / days.length) : 0;
          person.totals[m] = round(person.totals[m] + average);
          return average;
        });
        rows.push({
          employeeId: person.id,
          months,
          ...(Object.keys(daily).length ? { daily } : {}),
          ...(financial ? { costs } : {}),
        });
      }
      return {
        id: p.id,
        name: p.name,
        priority: p.priority,
        rows,
        ...(financial
          ? {
              costs: Array.from({ length: 12 }, (_, i) => sumCosts(rows.map((r) => r.costs![i]))),
              limit: p.budgetLimits?.length ? Number(p.budgetLimits[0].amount) : null,
            }
          : {}),
      };
    });
    return {
      year,
      owner,
      editable,
      financial,
      ...(owner ? { viewerFinancials: ws.viewerFinancials } : {}),
      employees,
      projects: result,
      lastTransfer: last?.operation === 'resource.transfer' ? last.id : null,
    };
  }
  view(actor: Actor, year: number, includeDaily = false) {
    return this.transaction((tx) => this.read(tx, actor, year, includeDaily));
  }

  async writeMonths(
    tx: Tx,
    actor: Actor,
    year: number,
    projectId: string,
    employeeId: string,
    edits: Map<number, number>,
    daily?: Record<string, number[]>,
    preserveRow = false,
  ) {
    const ws = await tx.workspace.findUniqueOrThrow({ where: { id: actor.workspaceId } });
    const [project, employee, before] = await Promise.all([
      tx.project.findFirst({ where: { id: projectId, workspaceId: ws.id } }),
      tx.employee.findFirst({ where: { id: employeeId, ...scope(ws) } }),
      tx.projectAssignment.findUnique({ where: { projectId_employeeId: { projectId, employeeId } } }),
    ]);
    if (!project || !employee) throw new NotFoundException('Проект или сотрудник не найден');
    const data = patchMonths(before, employee, year, edits, daily, preserveRow);
    if (!data) return null;
    const after = await tx.projectAssignment.upsert({
      where: { projectId_employeeId: { projectId, employeeId } },
      create: { projectId, employeeId, ...data },
      update: data,
    });
    return { employeeId, before: snapshot(before), id: after.id, after: after.updatedAt.toISOString(), version: after.version };
  }

  cell(
    actor: Actor,
    year: number,
    body: { projectId: string; employeeId: string; month: number; percent: number; expected: number },
  ) {
    if (
      !body ||
      typeof body.projectId !== 'string' ||
      typeof body.employeeId !== 'string' ||
      !body.projectId ||
      !body.employeeId
    )
      throw new BadRequestException('Укажите проект и сотрудника');
    checkMonth(body.month);
    checkPercent(body.expected);
    checkPercent(body.percent);
    return this.transaction(async (tx) => {
      const plan = await this.read(tx, actor, year);
      if (!plan.editable) throw new ForbiddenException();
      const p = plan.projects.find((p) => p.id === body.projectId);
      if (!p) throw new NotFoundException();
      const current = p.rows.find((r) => r.employeeId === body.employeeId)?.months[body.month - 1] ?? 0;
      if (current !== body.expected) throw new ConflictException('Ячейку изменили. Обновите план.');
      if (current !== body.percent) {
        const where = {projectId:p.id, employeeId:body.employeeId};
        const before = await tx.projectAssignment.findFirst({where});
        await this.writeMonths(tx, actor, year, p.id, body.employeeId, new Map([[body.month, body.percent]]));
        const after = await tx.projectAssignment.findFirstOrThrow({where});
        await record(tx,actor,before?'assignment.update':'assignment.create',before,after,'a:'+after.id);
      }
      return { saved: true };
    });
  }

  settings(
    actor: Actor,
    year: number,
    body: { viewerFinancials?: boolean; projectId?: string; limit?: number | null },
  ) {
    checkYear(year);
    return this.transaction(async (tx) => {
      const { owner } = await this.access(tx, actor);
      if (!owner) throw new ForbiddenException();
      if (typeof body.viewerFinancials === 'boolean') {
        await tx.workspace.update({
          where: { id: actor.workspaceId },
          data: { viewerFinancials: body.viewerFinancials, planRevision: {increment:1} },
        });
      } else {
        const { projectId, limit } = body;
        if (
          typeof projectId !== 'string' ||
          !projectId ||
          (limit !== null &&
            (typeof limit !== 'number' ||
              !Number.isFinite(limit) ||
              limit < 0 ||
              limit > 999999999999 ||
              round(limit) !== limit))
        )
          throw new BadRequestException('Некорректный лимит');
        if (!(await tx.project.findFirst({ where: { id: projectId, workspaceId: actor.workspaceId } })))
          throw new NotFoundException();
        if (limit === null) await tx.projectBudgetLimit.deleteMany({ where: { projectId, year } });
        else
          await tx.projectBudgetLimit.upsert({
            where: { projectId_year: { projectId, year } },
            create: { projectId, year, amount: limit },
            update: { amount: limit },
          });
      }
      return { saved: true };
    });
  }

  employment(actor: Actor, id: string, body: { hiredOn: string | null; leftOn: string | null }) {
    const date = (s: string | null) => {
      if (s === null) return null;
      if (
        typeof s !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
        !Number.isFinite(Date.parse(s)) ||
        iso(new Date(s)) !== s
      )
        throw new BadRequestException('Некорректная дата');
      return new Date(s);
    };
    const hiredOn = date(body.hiredOn),
      leftOn = date(body.leftOn);
    if (hiredOn && leftOn && hiredOn > leftOn) throw new BadRequestException('Увольнение раньше приёма');
    return this.transaction(async (tx) => {
      const { owner, ws } = await this.access(tx, actor);
      if (!owner) throw new ForbiddenException();
      const r = await tx.employee.updateMany({ where: { id, ...scope(ws) }, data: { hiredOn, leftOn } });
      if (!r.count) throw new NotFoundException();
      return { saved: true };
    });
  }

  async transfer(actor: Actor, year: number, body: ResourceTransfer) {
    checkMonth(body.month);
    checkPercent(body.amount);
    if (body.amount <= 0) throw new BadRequestException('Укажите положительный объём');
    return this.transaction(async (tx) => {
      const plan = await this.read(tx, actor, year);
      if (!plan.editable) throw new ForbiddenException();
      const candidate = suggestions(plan, body.month, body).find(
        (s) => s.projectId === body.projectId && s.from === body.from && s.to === body.to,
      );
      if (
        !candidate ||
        body.amount > candidate.amount ||
        ['sourceLoad', 'targetLoad', 'sourceCell', 'targetCell', 'exact', 'budgetDelta', 'reason'].some(
          (k) => candidate[k as keyof ResourceTransfer] !== body[k as keyof ResourceTransfer],
        )
      )
        throw new ConflictException('Предложение изменилось. Повторите подбор.');
      const items = [];
      for (const [id, value] of [
        [body.from, round(candidate.sourceCell - body.amount)],
        [body.to, round(candidate.targetCell + body.amount)],
      ] as const) {
        const change = await this.writeMonths(
          tx,
          actor,
          year,
          body.projectId,
          id,
          new Map([[body.month, value]]),
        );
        if (change) items.push(change);
      }
      await clearRedo(tx,actor);
      const log = await tx.planChange.create({
        data: {
          workspaceId: actor.workspaceId,
          actorUserId: actor.userId,
          operation: 'resource.transfer',
          details: { year, projectId: body.projectId, items } as Prisma.InputJsonValue,
        },
      });
      return { id: log.id };
    });
  }

  undo(actor: Actor, year: number, id: string) {
    return this.transaction(async (tx) => {
      const plan = await this.read(tx, actor, year);
      if (!plan.editable) throw new ForbiddenException();
      if (!id || plan.lastTransfer !== id) throw new ConflictException('Доступна отмена последней замены.');
      const record = await tx.planChange.findUniqueOrThrow({ where: { id } });
      const data = record.details as unknown as TransferRecord;
      for (const item of data.items) {
        const current = await tx.projectAssignment.findUnique({ where: { id: item.id } });
        if (!current || current.version !== item.version)
          throw new ConflictException('Назначение изменено после замены');
        if (!item.before) await tx.projectAssignment.delete({ where: { id: item.id } });
        else
          await tx.projectAssignment.update({
            where: { id: item.id },
            data: {
              allocationPercent: item.before.percent,
              assignmentStartDate: new Date(item.before.start),
              assignmentEndDate: new Date(item.before.end),
              loadProfile:
                item.before.profile === null ? Prisma.DbNull : (item.before.profile as Prisma.InputJsonValue),
            },
          });
      }
      await tx.planChange.update({where:{id},data:{undone:true}});
      await tx.planChange.create({
        data: {
          workspaceId: actor.workspaceId,
          actorUserId: actor.userId,
          operation: 'resource.undo',
          details: { year, transferId: id },
        },
      });
      return { saved: true };
    });
  }
}
