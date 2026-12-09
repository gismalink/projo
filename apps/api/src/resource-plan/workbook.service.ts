import { record } from "../collaboration/write";
import { ConflictException, BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Actor, ResourcePlanService, scope, Tx } from './resource-plan.service';
import { checkYear, monthStart, DAY } from './monthly';
import { nameKey, parseWorkbook, WorkbookData } from './workbook';

type Counts = { projects: number; employees: number; assignments: number };
class PreviewComplete extends Error {
  constructor(readonly counts: Counts) {
    super();
  }
}
function indexed<T extends { name: string }>(values: T[]) {
  const matches = new Map<string, T[]>();
  for (const entry of values) {
    const key = nameKey(entry.name);
    const list = matches.get(key) ?? [];
    list.push(entry);
    matches.set(key, list);
  }
  return (name: string) => {
    const found = matches.get(nameKey(name)) ?? [];
    if (found.length > 1) throw new BadRequestException('Несколько совпадений: ' + name);
    return found[0];
  };
}
@Injectable()
export class ResourceWorkbookService {
  constructor(private readonly plans: ResourcePlanService) {}
  async process(
    actor: Actor,
    year: number,
    file: Buffer,
    apply: boolean,
    expected?: string,
    newCompany = false,
  ) {
    checkYear(year);
    if (!file?.length) throw new BadRequestException('Выберите XLSX');
    const fileHash = createHash('sha256').update(file).digest('hex');
    let digest = fileHash;
    // Validate financial access before reading a workbook containing payroll.
    if (!newCompany && !(await this.plans.transaction((tx) => this.plans.access(tx, actor))).owner)
      throw new ForbiddenException();
    const key = createHash('sha256')
      .update(JSON.stringify(['resource-import', actor.userId, year, digest]))
      .digest('hex');
    const data = await parseWorkbook(file, year);
    const counts = {
      projects: data.projects.size,
      employees: data.people.size,
      assignments: data.assignments,
    };
    try {
      return await this.plans.transaction(async (tx) => {
        let workspaceId = actor.workspaceId;
        if (newCompany) {
          const prior = await tx.importReceipt.findUnique({ where: { key } });
          if (prior && apply) {
            digest=createHash('sha256').update(JSON.stringify([fileHash,year,null])).digest('hex');
            if(expected!==digest) throw new ConflictException('Повторите предпросмотр.');
            return { counts, digest, workspaceId: prior.workspaceId };
          }
          const company = await tx.company.create({
            data: {
              ownerUserId: actor.userId,
              name: 'Импорт ' + year + ' · ' + data.projects.values().next().value!.name,
            },
          });
          const created = await tx.workspace.create({
            data: {
              ownerUserId: actor.userId,
              companyId: company.id,
              name: 'Ресурсный план ' + year,
              members: { create: { userId: actor.userId, role: 'ADMIN' } },
            },
          });
          workspaceId = created.id;
        }
        const target = { ...actor, workspaceId };
        const { ws, owner } = await this.plans.access(tx, target);
        if (!owner) throw new ForbiddenException();
        if (!ws.companyId) throw new BadRequestException('Выберите план компании');
        digest = createHash('sha256').update(JSON.stringify([fileHash,year,newCompany ? null : [workspaceId,ws.planRevision]])).digest('hex');
        if (apply && expected !== digest) throw new ConflictException('План или файл изменился. Повторите предпросмотр.');
        await this.merge(tx, target, year, ws.companyId, data);
        if (apply) await record(tx,target,'import.xlsx',null,{year,...counts});
        if (!apply) throw new PreviewComplete(counts);
        if (newCompany)
          await tx.importReceipt.create({ data: { key, workspaceId, result: { counts, digest } } });
        return { counts, digest, workspaceId };
      });
    } catch (error) {
      if (error instanceof PreviewComplete) return { counts: error.counts, digest };
      throw error;
    }
  }

  private async merge(tx: Tx, actor: Actor, year: number, companyId: string, data: WorkbookData) {
    const workspaceId = actor.workspaceId;
    const findPerson = indexed(
      (await tx.employee.findMany({ where: scope({ id: workspaceId, companyId }) })).map((e) => ({
        ...e,
        name: e.fullName,
      })),
    );
    const findProject = indexed(await tx.project.findMany({ where: { workspaceId } }));
    const findDept = indexed(await tx.department.findMany({ where: { companyId } }));
    const departments = new Map<string, string>(),
      employees = new Map<string, string>();
    let role = await tx.role.findFirst({ where: { companyId, name: 'Imported' } });
    for (const [key, p] of data.people) {
      const existing = findPerson(p.name);
      let departmentId = existing?.departmentId;
      if (p.department) {
        const d = nameKey(p.department);
        departmentId = departments.get(d) ?? findDept(p.department)?.id;
        if (!departmentId)
          departmentId = (await tx.department.create({ data: { companyId, name: p.department } })).id;
        departments.set(d, departmentId);
      }
      const fields = {
        grade: p.grade || undefined,
        departmentId,
        ...(data.employmentColumns
          ? {
              hiredOn: p.hiredOn ? new Date(p.hiredOn) : null,
              leftOn: p.leftOn ? new Date(p.leftOn) : null,
              status: p.status,
            }
          : {}),
      };
      if (!existing && !role) role = await tx.role.create({ data: { companyId, name: 'Imported' } });
      const e = existing
        ? await tx.employee.update({ where: { id: existing.id }, data: fields })
        : await tx.employee.create({ data: { workspaceId, roleId: role!.id, fullName: p.name, ...fields } });
      employees.set(key, e.id);
      for (const r of p.salaries) {
        const validFrom = new Date(r.from);
        const prior = await tx.costRate.findFirst({
          where: { workspaceId, employeeId: e.id, validFrom, amountPerMonth: { not: null } },
        });
        const fields = {
          amountPerMonth: r.amount,
          amountPerHour: Number((r.amount / 168).toFixed(2)),
          currency: r.currency,
          validTo: r.to ? new Date(r.to) : null,
        };
        if (prior) await tx.costRate.update({ where: { id: prior.id }, data: fields });
        else await tx.costRate.create({ data: { workspaceId, employeeId: e.id, validFrom, ...fields } });
      }
    }
    const old = await this.plans.read(tx, actor, year, true);
    const startDate = new Date(monthStart(year, 0)),
      endDate = new Date(monthStart(year, 12) - DAY);
    for (const p of data.projects.values()) {
      const existing = findProject(p.name);
      const project = existing
        ? await tx.project.update({
            where: { id: existing.id },
            data: {
              priority: p.priority,
              // Only extend the project if the imported year is outside its existing period.
              ...(existing.startDate > endDate ? { startDate } : {}),
              ...(existing.endDate < startDate ? { endDate } : {}),
            },
          })
        : await tx.project.create({
            data: {
              workspaceId,
              name: p.name,
              code: 'RP-' + randomUUID().slice(0, 12),
              priority: p.priority,
              startDate,
              endDate,
            },
          });
      if (p.limit !== undefined)
        await tx.projectBudgetLimit.upsert({
          where: { projectId_year: { projectId: project.id, year } },
          create: { projectId: project.id, year, amount: p.limit },
          update: { amount: p.limit },
        });
      const previous = old.projects.find((v) => v.id === project.id);
      for (const [who, values] of p.rows) {
        const employeeId = employees.get(who)!;
        const row = previous?.rows.find((r) => r.employeeId === employeeId);
        const edits = new Map<number, number>();
        values.forEach((v, i) => {
          if (
            !row ||
            row.months[i] !== v ||
            (p.daily.has(who) &&
              JSON.stringify(p.daily.get(who)?.[i + 1]) !== JSON.stringify(row.daily?.[i + 1]))
          )
            edits.set(i + 1, v);
        });
        if (edits.size)
          await this.plans.writeMonths(
            tx,
            actor,
            year,
            project.id,
            employeeId,
            edits,
            p.daily.get(who),
            true,
          );
        await tx.projectMember.upsert({
          where: { projectId_employeeId: { projectId: project.id, employeeId } },
          create: { projectId: project.id, employeeId },
          update: {},
        });
      }
    }
  }
}
