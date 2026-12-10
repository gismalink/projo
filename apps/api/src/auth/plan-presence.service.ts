import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

// Presence is ephemeral. Each visible tab renews its own lease every six seconds.
const LEASE_MS = 20_000;

@Injectable()
export class PlanPresenceService {
  constructor(private readonly prisma: PrismaService) {}

  async visit(workspaceId: string, userId: string, tabId: string) {
    const key = { workspaceId, userId, tabId };
    const expires = new Date(Date.now() + LEASE_MS);
    await this.prisma.planTab.upsert({
      where: { workspaceId_userId_tabId: key },
      create: { ...key, expires },
      update: { expires },
    });
    await this.prisma.planTab.deleteMany({ where: { expires: { lte: new Date() } } });
    const tabs = await this.prisma.planTab.findMany({
      where: { workspaceId, expires: { gt: new Date() } },
      select: { userId: true },
    });
    const userIds = [...new Set(tabs.map((tab) => tab.userId))];
    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId, userId: { in: userIds } },
      select: { userId: true, role: true, user: { select: { fullName: true } } },
      orderBy: { userId: 'asc' },
    });
    return members.map(({ userId, role, user }) => ({
      userId,
      fullName: user.fullName,
      canEdit: role === 'ADMIN' || role === 'EDITOR',
    }));
  }

  async leave(workspaceId: string, userId: string, tabId: string) {
    await this.prisma.planTab.deleteMany({ where: { workspaceId, userId, tabId } });
  }
}
