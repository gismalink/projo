import { Prisma, Project, ProjectAssignment, ProjectBudgetLimit, ProjectMember } from '@prisma/client';
import { Actor, Tx, children, conflict, record } from './write';

type Snapshot = Project & {
  assignments?: ProjectAssignment[];
  members?: ProjectMember[];
  budgetLimits?: ProjectBudgetLimit[];
};
type Change<T> = {
  before: T | null;
  after: T | null;
  target?: string;
  parent?: { id: string; before: number; after: number };
};
export const reversible = new Set([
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

export async function actions(tx: Tx, user: Actor) {
  const where = {
    workspaceId: user.workspaceId,
    actorUserId: user.userId,
    operation: { in: [...reversible] },
    details: { path: ['target'], not: Prisma.AnyNull },
  };
  const [undo, redo] = await Promise.all([
    tx.planChange.findFirst({
      where: { ...where, undone: false },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    }),
    tx.planChange.findFirst({
      where: { ...where, undone: true, redoOrder: { not: null } },
      orderBy: { redoOrder: 'desc' },
      select: { id: true },
    }),
  ]);
  return { undo: undo?.id ?? null, redo: redo?.id ?? null };
}

// Versions are never rolled back. Only an exact restore by this author in this
// workspace makes two versions equivalent for a subsequent undo or redo.
function versions(tx: Tx, user: Actor) {
  const scope = { workspaceId: user.workspaceId, actorUserId: user.userId };
  async function original(version: number) {
    const alias = await tx.planRestore.findFirst({ where: { version, ...scope } });
    return alias?.original ?? version;
  }
  async function matches(actual: number, expected: number) {
    return actual === expected || (await original(actual)) === (await original(expected));
  }
  async function restored(version: number, source: number) {
    await tx.planRestore.create({ data: { ...scope, version, original: await original(source) } });
  }
  return { matches, restored };
}

export async function replay(tx: Tx, user: Actor, id: string, redo: boolean) {
  const where = { id, workspaceId: user.workspaceId, actorUserId: user.userId, undone: redo };
  const entry = await tx.planChange.findFirst({ where });
  if (!entry || !reversible.has(entry.operation) || (redo && entry.redoOrder === null)) return conflict(null);
  const data = entry.details as unknown as Change<Snapshot>;
  if (!data.target) return conflict(null);
  const { matches, restored } = versions(tx, user);
  const source = redo ? data.before : data.after;
  const destination = redo ? data.after : data.before;
  let replaySnapshot: Prisma.InputJsonValue | typeof Prisma.DbNull = Prisma.DbNull;
  if (entry.operation.startsWith('assignment.')) {
    const from = source as unknown as ProjectAssignment | null;
    const to = destination as unknown as ProjectAssignment | null;
    const parent = data.parent;
    const projectVersion = async (projectId: string) =>
      (
        await tx.project.findFirstOrThrow({
          where: { id: projectId, workspaceId: user.workspaceId },
          select: { version: true },
        })
      ).version;
    const restoreParent =
      parent && (await matches(await projectVersion(parent.id), redo ? parent.before : parent.after));
    if (from) {
      const row = await tx.projectAssignment.findFirst({
        where: { id: from.id, project: { workspaceId: user.workspaceId } },
      });
      if (!row || !(await matches(row.version, from.version))) return conflict(null);
      if (to) {
        if (to.projectId !== row.projectId) await projectVersion(to.projectId);
        const updated = await tx.projectAssignment.update({
          where: { id: row.id, version: row.version },
          data: assignmentData(to),
        });
        await restored(updated.version, to.version);
      } else await tx.projectAssignment.delete({ where: { id: row.id, version: row.version } });
    } else if (to) {
      // A deleted row has no version to check. A later project move must
      // not reintroduce an assignment at the old dates.
      if (parent && !restoreParent) return conflict(null);
      await projectVersion(to.projectId);
      const created = await tx.projectAssignment.create({ data: { id: to.id, ...assignmentData(to) } });
      await restored(created.version, to.version);
    }
    if (parent && restoreParent)
      await restored(await projectVersion(parent.id), redo ? parent.after : parent.before);
  } else {
    if (source) {
      const row = await tx.project.findFirst({
        where: { id: source.id, workspaceId: user.workspaceId },
        include: children,
      });
      if (!row || !(await matches(row.version, source.version))) return conflict(null);
      if (destination) {
        await tx.project.update({
          where: { id: row.id, version: row.version },
          data: projectData(destination),
        });
        if (entry.operation === 'project.shift')
          for (const a of destination.assignments ?? []) {
            const result = await tx.projectAssignment.update({
              where: { id: a.id, projectId: row.id },
              data: assignmentData(a),
            });
            await restored(result.version, a.version);
          }
      } else {
        // Original copy events only stored the project header. Capture the
        // full team and budget limits before removing it, including legacy copies.
        if (!redo) replaySnapshot = JSON.parse(JSON.stringify(row));
        await tx.project.delete({ where: { id: row.id, version: row.version } });
      }
    } else if (destination) {
      const snapshot =
        redo && entry.replaySnapshot ? (entry.replaySnapshot as unknown as Snapshot) : destination;
      await tx.project.create({
        data: { id: snapshot.id, workspaceId: user.workspaceId, ...projectData(snapshot) },
      });
      for (const a of snapshot.assignments ?? []) {
        const result = await tx.projectAssignment.create({ data: { id: a.id, ...assignmentData(a) } });
        await restored(result.version, a.version);
      }
      if (snapshot.members?.length) await tx.projectMember.createMany({ data: snapshot.members });
      if (snapshot.budgetLimits?.length)
        await tx.projectBudgetLimit.createMany({ data: snapshot.budgetLimits });
    }
    if (destination) {
      const final = await tx.project.findUniqueOrThrow({
        where: { id: destination.id },
        select: { version: true },
      });
      await restored(final.version, destination.version);
    }
  }
  const redoOrder = redo
    ? null
    : (await tx.$queryRaw<{ rank: number }[]>`SELECT nextval('projo_redo_order')::int AS rank`)[0].rank;
  await tx.planChange.update({ where: { id }, data: { undone: !redo, redoOrder, replaySnapshot } });
  await record(tx, user, (redo ? 'redo.' : 'undo.') + entry.operation, source, destination, data.target);
  return { saved: true, ...(await actions(tx, user)) };
}
