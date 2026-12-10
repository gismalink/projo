import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../common/prisma.service';

export type Tx = Prisma.TransactionClient;
export type Actor = { workspaceId: string; userId: string; role: string };

export function conflict(current: { version: number } | null, message = 'Запись изменена другим редактором') {
  throw new ConflictException({ message, currentVersion: current?.version ?? null });
}

export function checkVersion(row: { version: number }, expected: number) {
  if (row.version !== expected) conflict(row);
}

// All timeline writers acquire the same short-lived plan lock before reading.
// PostgreSQL also changes the row versions for writes through resource planning and imports.
export async function planWrite<T>(db: PrismaService, actor: Actor, write: (tx: Tx) => Promise<T>) {
  try {
    return await db.$transaction(
      async (tx) => {
        const { workspaceId, userId } = actor;
        await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${workspaceId} FOR UPDATE`;
        const member = await tx.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId } },
        });
        if (!member || !['ADMIN', 'EDITOR'].includes(member.role)) throw new ForbiddenException();
        return write(tx);
      },
      { timeout: 30000 },
    );
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2034', 'P2025', 'P2002', 'P2003'].includes(e.code)
    )
      conflict(null, 'Данные изменились или запись уже существует. Обновите план.');
    throw e;
  }
}

export const children = { assignments: true, members: true, budgetLimits: true } as const;

export async function record(
  tx: Tx,
  actor: Pick<Actor, 'workspaceId' | 'userId'>,
  operation: string,
  before: unknown,
  after: unknown,
  target?: string,
  parent?: { id: string; before: number; after: number },
) {
  if (!operation.startsWith('undo.') && !operation.startsWith('redo.')) {
    await clearRedo(tx, actor);
  }
  const details = JSON.parse(JSON.stringify({ before, after, target, parent }));
  return tx.planChange.create({
    data: {
      workspaceId: actor.workspaceId,
      actorUserId: actor.userId,
      operation,
      details,
    },
  });
}

export async function clearRedo(tx: Tx, actor: Pick<Actor, 'workspaceId' | 'userId'>) {
  await tx.planChange.updateMany({
    where: { workspaceId: actor.workspaceId, actorUserId: actor.userId, redoOrder: { not: null } },
    data: { redoOrder: null, replaySnapshot: Prisma.DbNull },
  });
}
