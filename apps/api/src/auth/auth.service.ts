import { createHash, randomBytes } from 'node:crypto';
import { WorkspaceAccessService } from '../users/workspace-access.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { AppRole } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { ErrorCode } from '../common/error-codes';
import { AppRoleValue } from '../common/decorators/roles.decorator';
import { PrismaService } from '../common/prisma.service';
import { UsersService } from '../users/users.service';

const COMPANY_HOME_WORKSPACE_PREFIX = '__company_home__:';

type LoginResponse = {
  accessToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: string;
    workspaceId: string;
    workspaceRole: string;
  };
};

type AccountUser = {
  id: string;
  email: string;
  fullName: string;
  role: string;
  workspaceId: string;
  workspaceRole: string;
};

type ProjectAccessItem = {
  id: string;
  name: string;
  role: string;
  isOwner: boolean;
  previewYear: number;
  hasAssignments: boolean;
  projectsCount: number;
  totalAllocationPercent: number;
  peakAllocationPercent: number;
  monthlyLoadStats: Array<{
    month: number;
    avgAllocationPercent: number;
    peakAllocationPercent: number;
  }>;
};

type ProjectsResponse = {
  activeProjectId: string;
  myProjects: ProjectAccessItem[];
  sharedProjects: ProjectAccessItem[];
};

type CompanyAccessItem = {
  id: string;
  name: string;
  isOwner: boolean;
  projectsCount: number;
};

type CompaniesResponse = {
  activeCompanyId: string;
  companies: CompanyAccessItem[];
};

type CompanyNameResponse = {
  id: string;
  name: string;
};

type AdminOverviewResponse = {
  companyId: string;
  companyName: string;
  totalUsers: number;
  totalProjects: number;
  users: Array<{
    userId: string;
    email: string;
    fullName: string;
    projectsCount: number;
    ownedProjectsCount: number;
  }>;
  topUsers: Array<{
    userId: string;
    email: string;
    fullName: string;
    projectsCount: number;
    ownedProjectsCount: number;
  }>;
  companies: Array<{
    companyId: string;
    companyName: string;
    totalUsers: number;
    totalProjects: number;
  }>;
};

type ProjectMemberItem = {
  userId: string;
  email: string;
  fullName: string;
  role: string;
  isOwner: boolean;
};

type ProjectMembersResponse = {
  projectId: string;
  members: ProjectMemberItem[];
};

type ProjectNameResponse = {
  id: string;
  name: string;
};

@Injectable()
export class AuthService {
  private static readonly SUPER_ADMIN_EMAIL = 'gismalink@gmail.com';

  constructor(
    private readonly prisma: PrismaService,
    private readonly usersService: UsersService,
    private readonly workspaceAccess: WorkspaceAccessService,
    private readonly jwtService: JwtService,
  ) {}

  private normalizeEmail(email: string) {
    return email.trim().toLowerCase();
  }

  private canUseAdminConsole(email: string) {
    const normalizedEmail = this.normalizeEmail(email);
    return normalizedEmail === AuthService.SUPER_ADMIN_EMAIL;
  }

  private mapUser(payload: {
    user: { id: string; email: string; fullName: string; appRole: string };
    workspaceId: string;
    workspaceRole: string;
  }): AccountUser {
    return {
      id: payload.user.id,
      email: payload.user.email,
      fullName: payload.user.fullName,
      role: payload.user.appRole,
      workspaceId: payload.workspaceId,
      workspaceRole: payload.workspaceRole,
    };
  }

  private async issueAccessToken(payload: {
    user: { id: string; email: string; appRole: string };
    workspaceId: string;
    workspaceRole: string;
  }) {
    const role = payload.workspaceRole as unknown as AppRoleValue;
    return this.jwtService.signAsync({
      sub: payload.user.id,
      email: payload.user.email,
      role,
      workspaceId: payload.workspaceId,
    });
  }

  async bindSession(userId: string, workspaceId: string): Promise<LoginResponse> {
    const context = await this.usersService.resolveAuthContextByUserId(userId, workspaceId);
    if (!context) throw new UnauthorizedException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    return { accessToken: await this.issueAccessToken(context), user: this.mapUser(context) };
  }

  async login(email: string, password: string): Promise<LoginResponse> {
    const context = await this.usersService.resolveAuthContextByEmail(this.normalizeEmail(email));
    if (!context) {
      throw new UnauthorizedException(ErrorCode.AUTH_INVALID_CREDENTIALS);
    }

    const isValid = await bcrypt.compare(password, context.user.passwordHash);
    if (!isValid) {
      throw new UnauthorizedException(ErrorCode.AUTH_INVALID_CREDENTIALS);
    }

    const accessToken = await this.issueAccessToken({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });

    return {
      accessToken,
      user: this.mapUser({
        user: context.user,
        workspaceId: context.workspaceId,
        workspaceRole: context.workspaceRole,
      }),
    };
  }

  async register(email: string, fullName: string, password: string): Promise<LoginResponse> {
    const normalizedEmail = this.normalizeEmail(email);
    const existing = await this.usersService.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictException(ErrorCode.AUTH_EMAIL_ALREADY_EXISTS);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await this.usersService.createUser({
      email: normalizedEmail,
      fullName,
      passwordHash,
      appRole: AppRole.VIEWER,
    });

    const context = await this.usersService.resolveAuthContextByUserId(created.id);
    if (!context) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    const accessToken = await this.issueAccessToken({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });

    return {
      accessToken,
      user: this.mapUser({
        user: context.user,
        workspaceId: context.workspaceId,
        workspaceRole: context.workspaceRole,
      }),
    };
  }

  async getMe(userId: string, workspaceId?: string): Promise<AccountUser> {
    const context = await this.usersService.resolveAuthContextByUserId(userId, workspaceId);
    if (!context) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    return this.mapUser({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });
  }

  async updateMe(userId: string, fullName: string, workspaceId?: string): Promise<AccountUser> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }
    const updated = await this.usersService.updateProfile(userId, { fullName });

    const context = await this.usersService.resolveAuthContextByUserId(updated.id, workspaceId);
    if (!context) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    return this.mapUser({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });
  }

  async getMyProjects(userId: string, activeProjectId: string): Promise<ProjectsResponse> {
    const items = await this.usersService.listProjectMembershipsInActiveCompany(userId, activeProjectId);
    const stats = await this.usersService.listWorkspaceProjectStats(items.map((item) => item.workspaceId));
    const statsByWorkspaceId = new Map(stats.map(item => [item.workspaceId, item]));

    const projectItems = items.map((item) => ({
      id: item.workspaceId,
      name: item.workspaceName,
      role: item.role,
      isOwner: item.ownerUserId === userId,
      previewYear: statsByWorkspaceId.get(item.workspaceId)?.previewYear ?? new Date().getUTCFullYear(),
      hasAssignments: statsByWorkspaceId.get(item.workspaceId)?.hasAssignments ?? false,
      projectsCount: statsByWorkspaceId.get(item.workspaceId)?.projectsCount ?? 0,
      totalAllocationPercent: statsByWorkspaceId.get(item.workspaceId)?.totalAllocationPercent ?? 0,
      peakAllocationPercent: statsByWorkspaceId.get(item.workspaceId)?.peakAllocationPercent ?? 0,
      monthlyLoadStats: statsByWorkspaceId.get(item.workspaceId)?.monthlyLoadStats ?? [],
    }));

    return {
      activeProjectId,
      myProjects: projectItems.filter((item) => item.isOwner),
      sharedProjects: projectItems.filter((item) => !item.isOwner),
    };
  }

  async getMyCompanies(userId: string, workspaceId?: string): Promise<CompaniesResponse> {
    const list = await this.usersService.listCompaniesForUser(userId, workspaceId);
    const companyIds = list.companies.map((item) => item.companyId);

    const workspaces = await this.prisma.workspace.findMany({
      where: {
        companyId: {
          in: companyIds,
        },
        NOT: {
          name: {
            startsWith: COMPANY_HOME_WORKSPACE_PREFIX,
          },
        },
      },
      select: {
        companyId: true,
      },
    });

    const projectsCountByCompanyId = new Map<string, number>();
    for (const workspace of workspaces) {
      if (!workspace.companyId) continue;
      projectsCountByCompanyId.set(workspace.companyId, (projectsCountByCompanyId.get(workspace.companyId) ?? 0) + 1);
    }

    return {
      activeCompanyId: list.activeCompanyId,
      companies: list.companies.map((item) => ({
        id: item.companyId,
        name: item.companyName,
        isOwner: item.ownerUserId === userId,
        projectsCount: projectsCountByCompanyId.get(item.companyId) ?? 0,
      })),
    };
  }

  async getAdminOverview(userId: string, workspaceId: string): Promise<AdminOverviewResponse> {
    const me = await this.usersService.findById(userId);
    if (!me) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    if (!this.canUseAdminConsole(me.email)) {
      throw new ForbiddenException(ErrorCode.AUTH_COMPANY_ACCESS_DENIED);
    }

    return this.usersService.getAdminCompanyOverview(workspaceId);
  }

  async createCompany(userId: string, name: string): Promise<LoginResponse> {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new BadRequestException(ErrorCode.AUTH_COMPANY_NAME_REQUIRED);
    }

    const created = await this.usersService.createCompany(userId, trimmedName);
    if (!created) {
      throw new UnauthorizedException(ErrorCode.AUTH_COMPANY_ACCESS_DENIED);
    }

    const context = await this.usersService.resolveAuthContextByUserId(userId, created.workspaceId);
    if (!context) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    const accessToken = await this.issueAccessToken({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });

    return {
      accessToken,
      user: this.mapUser({
        user: context.user,
        workspaceId: context.workspaceId,
        workspaceRole: context.workspaceRole,
      }),
    };
  }

  async switchCompany(userId: string, companyId: string): Promise<LoginResponse> {
    const switched = await this.usersService.switchActiveCompany(userId, companyId);
    if (!switched) {
      throw new UnauthorizedException(ErrorCode.AUTH_COMPANY_ACCESS_DENIED);
    }

    const context = await this.usersService.resolveAuthContextByUserId(userId, switched.workspaceId);
    if (!context) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    const accessToken = await this.issueAccessToken({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });

    return {
      accessToken,
      user: this.mapUser({
        user: context.user,
        workspaceId: context.workspaceId,
        workspaceRole: context.workspaceRole,
      }),
    };
  }

  async updateCompanyName(userId: string, companyId: string, name: string): Promise<CompanyNameResponse> {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new BadRequestException(ErrorCode.AUTH_COMPANY_NAME_REQUIRED);
    }

    const updated = await this.usersService.renameCompany(userId, companyId, trimmedName);
    if (!updated) {
      throw new UnauthorizedException(ErrorCode.AUTH_COMPANY_ACCESS_DENIED);
    }

    return {
      id: updated.id,
      name: updated.name,
    };
  }

  async deleteCompany(userId: string, companyId: string, workspaceId: string): Promise<LoginResponse> {
    const deleted = await this.usersService.deleteCompany(userId, companyId);
    if (!deleted) {
      throw new UnauthorizedException(ErrorCode.AUTH_COMPANY_ACCESS_DENIED);
    }

    const remaining = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } }, select: { workspaceId: true },
    });
    const context = await this.usersService.resolveAuthContextByUserId(userId, remaining?.workspaceId);
    if (!context) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    const accessToken = await this.issueAccessToken({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });

    return {
      accessToken,
      user: this.mapUser({
        user: context.user,
        workspaceId: context.workspaceId,
        workspaceRole: context.workspaceRole,
      }),
    };
  }

  async createProjectSpace(userId: string, name: string, workspaceId?: string): Promise<LoginResponse> {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new BadRequestException(ErrorCode.AUTH_PROJECT_NAME_REQUIRED);
    }

    const created = await this.usersService.createProjectSpace(userId, trimmedName, workspaceId);

    const context = await this.usersService.resolveAuthContextByUserId(userId, created.id);
    if (!context) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    const accessToken = await this.issueAccessToken({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });

    return {
      accessToken,
      user: this.mapUser({
        user: context.user,
        workspaceId: context.workspaceId,
        workspaceRole: context.workspaceRole,
      }),
    };
  }

  async switchProjectSpace(userId: string, projectId: string): Promise<LoginResponse> {
    const switched = await this.workspaceAccess.switchActiveProjectSpace(userId, projectId);
    if (!switched) {
      throw new UnauthorizedException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    }

    const context = await this.usersService.resolveAuthContextByUserId(userId, switched.workspaceId);
    if (!context) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    const accessToken = await this.issueAccessToken({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });

    return {
      accessToken,
      user: this.mapUser({
        user: context.user,
        workspaceId: context.workspaceId,
        workspaceRole: context.workspaceRole,
      }),
    };
  }

  async updateProjectSpaceName(userId: string, projectId: string, name: string): Promise<ProjectNameResponse> {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new BadRequestException(ErrorCode.AUTH_PROJECT_NAME_REQUIRED);
    }

    const updated = await this.usersService.renameProjectSpace(userId, projectId, trimmedName);
    if (!updated) {
      throw new UnauthorizedException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    }

    return {
      id: updated.id,
      name: updated.name,
    };
  }

  async deleteProjectSpace(userId: string, projectId: string, workspaceId: string): Promise<LoginResponse> {
    const deleted = await this.usersService.deleteProjectSpace(userId, projectId);
    if (!deleted) {
      throw new UnauthorizedException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    }

    const remaining = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } }, select: { workspaceId: true },
    });
    const context = await this.usersService.resolveAuthContextByUserId(userId, remaining?.workspaceId);
    if (!context) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    const accessToken = await this.issueAccessToken({
      user: context.user,
      workspaceId: context.workspaceId,
      workspaceRole: context.workspaceRole,
    });

    return {
      accessToken,
      user: this.mapUser({
        user: context.user,
        workspaceId: context.workspaceId,
        workspaceRole: context.workspaceRole,
      }),
    };
  }

  async copyProjectSpace(userId: string, projectId: string, name: string): Promise<ProjectNameResponse> {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new BadRequestException(ErrorCode.AUTH_PROJECT_NAME_REQUIRED);
    }

    const copied = await this.usersService.copyProjectSpace(userId, projectId, trimmedName);
    if (!copied) {
      throw new UnauthorizedException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    }

    return {
      id: copied.id,
      name: copied.name,
    };
  }

  async getProjectMembers(userId: string, projectId: string): Promise<ProjectMembersResponse> {
    const members = await this.usersService.listProjectMembersForUser(userId, projectId);
    if (!members) {
      throw new UnauthorizedException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    }

    return {
      projectId,
      members: members.map((member) => ({
        userId: member.userId,
        email: member.email,
        fullName: member.fullName,
        role: member.role,
        isOwner: member.isOwner,
      })),
    };
  }

  async createInviteLink(userId: string, workspaceId: string, permission: 'viewer' | 'editor') {
    const plan = await this.prisma.workspace.findFirst({
      where: { id: workspaceId, ownerUserId: userId, NOT: { name: { startsWith: COMPANY_HOME_WORKSPACE_PREFIX } } },
      select: { id: true },
    });
    if (!plan) throw new ForbiddenException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);

    const code = randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(code).digest('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const role = permission === 'editor' ? AppRole.EDITOR : AppRole.VIEWER;
    await this.prisma.$transaction([
      this.prisma.workspaceInvitation.deleteMany({ where: { workspaceId, expiresAt: { lte: new Date() } } }),
      this.prisma.workspaceInvitation.create({ data: { digest, workspaceId, role, expiresAt } }),
    ]);
    return { code, expiresAt };
  }

  async acceptInviteLink(userId: string, code: string): Promise<LoginResponse> {
    const digest = createHash('sha256').update(code).digest('hex');
    const workspaceId = await this.prisma.$transaction(async tx => {
      const invite = await tx.workspaceInvitation.findUnique({
        where: { digest },
        include: { workspace: { select: { ownerUserId: true } } },
      });
      if (!invite || invite.expiresAt <= new Date()) throw new NotFoundException(ErrorCode.AUTH_INVITATION_INVALID);
      if (invite.workspace.ownerUserId === userId) throw new ForbiddenException(ErrorCode.AUTH_INVITATION_OWNER);

      // Only one transaction can delete the invitation. A failed membership change rolls it back.
      const claimed = await tx.workspaceInvitation.deleteMany({ where: { digest, expiresAt: { gt: new Date() } } });
      if (!claimed.count) throw new NotFoundException(ErrorCode.AUTH_INVITATION_INVALID);

      const { workspaceId, role } = invite;
      await tx.workspaceMember.createMany({ data: [{ workspaceId, userId, role }], skipDuplicates: true });
      if (role === AppRole.EDITOR) {
        await tx.workspaceMember.updateMany({
          where: { workspaceId, userId, role: AppRole.VIEWER },
          data: { role: AppRole.EDITOR },
        });
      }
      await tx.user.update({ where: { id: userId }, data: { activeWorkspaceId: workspaceId } });
      return workspaceId;
    });
    return this.bindSession(userId, workspaceId);
  }

  async inviteProjectMember(
    userId: string,
    projectId: string,
    email: string,
    permission: 'viewer' | 'editor',
  ): Promise<ProjectMembersResponse> {
    const role = permission === 'editor' ? AppRole.EDITOR : AppRole.VIEWER;
    const invited = await this.usersService.inviteProjectMemberByEmail(userId, projectId, this.normalizeEmail(email), role);

    if (invited === 'FORBIDDEN') {
      throw new UnauthorizedException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    }

    if (invited === 'USER_NOT_FOUND') {
      throw new NotFoundException(ErrorCode.AUTH_PROJECT_INVITE_USER_NOT_FOUND);
    }

    return {
      projectId,
      members: invited.map((member) => ({
        userId: member.userId,
        email: member.email,
        fullName: member.fullName,
        role: member.role,
        isOwner: member.isOwner,
      })),
    };
  }

  async updateProjectMemberPermission(
    userId: string,
    projectId: string,
    targetUserId: string,
    permission: 'viewer' | 'editor',
  ): Promise<ProjectMembersResponse> {
    const role = permission === 'editor' ? AppRole.EDITOR : AppRole.VIEWER;
    const updated = await this.usersService.updateProjectMemberPermission(userId, projectId, targetUserId, role);

    if (updated === 'FORBIDDEN') {
      throw new UnauthorizedException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    }

    if (updated === 'TARGET_NOT_FOUND') {
      throw new NotFoundException(ErrorCode.AUTH_PROJECT_MEMBER_NOT_FOUND);
    }

    if (updated === 'OWNER_IMMUTABLE') {
      throw new BadRequestException(ErrorCode.AUTH_PROJECT_OWNER_IMMUTABLE);
    }

    return {
      projectId,
      members: updated.map((member) => ({
        userId: member.userId,
        email: member.email,
        fullName: member.fullName,
        role: member.role,
        isOwner: member.isOwner,
      })),
    };
  }

  async removeProjectMember(userId: string, projectId: string, targetUserId: string): Promise<ProjectMembersResponse> {
    const updated = await this.usersService.removeProjectMember(userId, projectId, targetUserId);

    if (updated === 'FORBIDDEN') {
      throw new UnauthorizedException(ErrorCode.AUTH_PROJECT_ACCESS_DENIED);
    }

    if (updated === 'TARGET_NOT_FOUND') {
      throw new NotFoundException(ErrorCode.AUTH_PROJECT_MEMBER_NOT_FOUND);
    }

    if (updated === 'OWNER_IMMUTABLE') {
      throw new BadRequestException(ErrorCode.AUTH_PROJECT_OWNER_IMMUTABLE);
    }

    return {
      projectId,
      members: updated.map((member) => ({
        userId: member.userId,
        email: member.email,
        fullName: member.fullName,
        role: member.role,
        isOwner: member.isOwner,
      })),
    };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException(ErrorCode.AUTH_USER_NOT_FOUND);
    }

    const isCurrentValid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isCurrentValid) {
      throw new UnauthorizedException(ErrorCode.AUTH_PASSWORD_INVALID);
    }

    const isSamePassword = await bcrypt.compare(newPassword, user.passwordHash);
    if (isSamePassword) {
      throw new BadRequestException(ErrorCode.AUTH_PASSWORD_SAME_AS_OLD);
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.usersService.updatePasswordHash(userId, passwordHash);

    return { success: true };
  }

  logout() {
    return { success: true };
  }
}
