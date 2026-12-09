import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

// Presence is ephemeral. Each visible tab renews its own lease every six seconds.
const LEASE_MS = 20_000;
type Tab = { userId: string; timer: NodeJS.Timeout };

@Injectable()
export class PlanPresenceService {
  private readonly plans = new Map<string, Map<string, Tab>>();

  constructor(private readonly prisma: PrismaService) {}

  async visit(workspaceId: string, userId: string, tabId: string) {
    const tabs = this.plans.get(workspaceId) ?? new Map<string, Tab>();
    this.plans.set(workspaceId, tabs);
    const key = userId + ':' + tabId;
    const existing = tabs.get(key);
    if (existing) {
      existing.timer.refresh();
    } else {
      const timer = setTimeout(() => this.leave(workspaceId, userId, tabId), LEASE_MS);
      tabs.set(key, { userId, timer: timer.unref() });
    }

    // Recheck current membership and permissions, including changes made between heartbeats.
    const userIds = [...new Set(Array.from(tabs.values(), tab => tab.userId))];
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

  leave(workspaceId: string, userId: string, tabId: string) {
    const tabs = this.plans.get(workspaceId);
    const key = userId + ':' + tabId;
    const tab = tabs?.get(key);
    if (!tabs || !tab) return;
    clearTimeout(tab.timer);
    tabs.delete(key);
    if (!tabs.size) this.plans.delete(workspaceId);
  }
}
