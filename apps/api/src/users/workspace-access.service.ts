import { AppRole } from '@prisma/client';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { ErrorCode } from '../common/error-codes';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class WorkspaceAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async requireMembership(userId: string, workspaceId: string) {
    const member = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { userId, workspaceId } },
      select: { workspaceId: true, role: true },
    });
    if (!member) throw new ForbiddenException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    return { workspaceId: member.workspaceId, workspaceRole: member.role };
  }

  async createPlan(userId: string, name: string, companyId: string) {
    return this.prisma.$transaction(async tx => {
      const company = await tx.company.findUnique({ where: { id: companyId }, select: { ownerUserId: true } });
      if (company?.ownerUserId !== userId) throw new ForbiddenException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
      const workspace = await tx.workspace.create({
        data: {
          name,
          ownerUserId: userId,
          companyId,
        },
      });

      await tx.workspaceMember.create({
        data: {
          workspaceId: workspace.id,
          userId,
          role: AppRole.ADMIN,
        },
      });

      await tx.user.update({
        where: { id: userId },
        data: {
          activeWorkspaceId: workspace.id,
        },
      });

      return workspace;
    });
  }

  async switchActiveProjectSpace(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
      select: {
        workspaceId: true,
      },
    });

    if (!membership) {
      return null;
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { activeWorkspaceId: workspaceId },
    });

    return membership;
  }
}
