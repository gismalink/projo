import { Actor, children, checkVersion, conflict, planWrite, record, Tx } from '../collaboration/write';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createAssignmentLoadPercentResolver } from '../common/load-profile.utils';
import { ErrorCode } from '../common/error-codes';
import { PrismaService } from '../common/prisma.service';
import { employed } from '../resource-plan/monthly';
import { createCostCalendar, DAY_MS } from './project-cost-calendar';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

const PROJECT_PERSON_SELECT = {
  id: true,
  fullName: true,
  hiredOn: true,
  leftOn: true,
  status: true,
  email: true,
  grade: true,
  roleId: true,
  defaultCapacityHoursPerDay: true,
  role: { select: { name: true } },
} satisfies Prisma.EmployeeSelect;

const PROJECT_DETAIL_INCLUDE = {
  teamTemplate: {
    include: {
      roles: {
        orderBy: { position: 'asc' },
        include: {
          role: {
            select: {
              id: true,
              name: true,
              shortName: true,
            },
          },
        },
      },
    },
  },
  members: {
    include: {
      employee: {
        select: PROJECT_PERSON_SELECT,
      },
    },
    orderBy: { createdAt: 'asc' },
  },
  assignments: {
    include: {
      employee: {
        select: PROJECT_PERSON_SELECT,
      },
    },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.ProjectInclude;

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  private async nextCopiedProjectCode(db: Tx, workspaceId: string, baseCode: string) {
    let suffix = 1;
    let candidate = `${baseCode}-copy`;
    while (true) {
      const existing = await db.project.findFirst({
        where: {
          workspaceId,
          code: candidate,
        },
        select: { id: true },
      });
      if (!existing) return candidate;
      suffix += 1;
      candidate = `${baseCode}-copy-${suffix}`;
    }
  }

  private toPrismaJsonInput(value: Prisma.JsonValue | null | undefined) {
    if (value === undefined) return undefined;
    if (value === null) return Prisma.JsonNull;
    return value as Prisma.InputJsonValue;
  }

  private async ensureTeamTemplateExists(db: Tx, workspaceId: string, templateId: string) {
    const scope = await this.getWorkspaceScope(db, workspaceId);
    const template = await db.projectTeamTemplate.findFirst({
      where: {
        id: templateId,
        ...(scope.companyId ? { companyId: scope.companyId } : { companyId: null }),
      },
      select: { id: true },
    });
    if (!template) {
      throw new NotFoundException(ErrorCode.PROJECT_TEAM_TEMPLATE_NOT_FOUND);
    }
  }

  private startOfUtcDay(value: Date): Date {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }

  private ensureDateRange(startDate: Date, endDate: Date) {
    if (endDate < startDate) {
      throw new BadRequestException(ErrorCode.PROJECT_DATE_RANGE_INVALID);
    }
  }

  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException(ErrorCode.PROJECT_CODE_ALREADY_EXISTS);
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      throw new ConflictException('Project changed concurrently. Refresh the plan and retry.');
    }
    throw error;
  }

  async create(actor: Actor, dto: CreateProjectDto) {
    const { workspaceId } = actor;
    return planWrite(this.prisma, actor, async (tx) => {
      const startDate = new Date(dto.startDate);
      const endDate = new Date(dto.endDate);
      this.ensureDateRange(startDate, endDate);

      if (dto.teamTemplateId) {
        await this.ensureTeamTemplateExists(tx, workspaceId, dto.teamTemplateId);
      }

      const result = await tx.project
        .create({
          data: {
            workspaceId,
            code: dto.code,
            name: dto.name,
            description: dto.description,
            status: dto.status ?? 'planned',
            priority: dto.priority ?? 3,
            startDate,
            endDate,
            links: dto.links ?? [],
            teamTemplateId: dto.teamTemplateId || undefined,
          },
        })
        .catch((error) => this.handlePrismaError(error));
      await record(tx, actor, 'project.create', null, result, 'p:' + result.id);
      return result;
    });
  }

  private async ensureProjectExists(db: Tx, workspaceId: string, projectId: string) {
    const project = await db.project.findFirst({ where: { id: projectId, workspaceId }, select: { id: true } });
    if (!project) {
      throw new NotFoundException(ErrorCode.PROJECT_NOT_FOUND);
    }
  }

  private async getWorkspaceScope(
    db: Tx,
    workspaceId: string,
  ): Promise<{ ownerUserId: string; companyId: string | null }> {
    const workspace = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { ownerUserId: true, companyId: true },
    });

    if (!workspace) {
      throw new NotFoundException(ErrorCode.PROJECT_NOT_FOUND);
    }

    return {
      ownerUserId: workspace.ownerUserId,
      companyId: workspace.companyId,
    };
  }

  private async ensureEmployeeExists(db: Tx, workspaceId: string, employeeId: string) {
    const scope = await this.getWorkspaceScope(db, workspaceId);
    const employee = await db.employee.findFirst({
      where: {
        id: employeeId,
        workspace: {
          ...(scope.companyId ? { companyId: scope.companyId } : { ownerUserId: scope.ownerUserId }),
        },
      },
      select: { id: true },
    });
    if (!employee) {
      throw new NotFoundException(ErrorCode.EMPLOYEE_NOT_FOUND);
    }
  }

  async listMembers(workspaceId: string, projectId: string) {
    await this.ensureProjectExists(this.prisma, workspaceId, projectId);

    return this.prisma.projectMember.findMany({
      where: {
        projectId,
        project: {
          workspaceId,
        },
      },
      include: {
        employee: {
          include: {
            role: true,
            department: true,
          },
        },
      },
      orderBy: [{ createdAt: 'asc' }],
    });
  }

  async addMember(actor: Actor, projectId: string, employeeId: string) {
    const { workspaceId } = actor;
    return planWrite(this.prisma, actor, async (tx) => {
      await Promise.all([
        this.ensureProjectExists(tx, workspaceId, projectId),
        this.ensureEmployeeExists(tx, workspaceId, employeeId),
      ]);

      const existing = await tx.projectMember.findUnique({
        where: {
          projectId_employeeId: {
            projectId,
            employeeId,
          },
        },
        select: { id: true },
      });

      if (existing) {
        throw new ConflictException(ErrorCode.PROJECT_MEMBER_ALREADY_EXISTS);
      }

      const result = await tx.projectMember.create({
        data: {
          projectId,
          employeeId,
        },
        include: {
          employee: {
            include: {
              role: true,
              department: true,
            },
          },
        },
      });
      await record(tx, actor, 'project.addMember', null, { projectId, employeeId }, 'p:' + projectId);
      return result;
    });
  }

  async removeMember(actor: Actor, projectId: string, employeeId: string) {
    const { workspaceId } = actor;
    return planWrite(this.prisma, actor, async (tx) => {
      await this.ensureProjectExists(tx, workspaceId, projectId);

      const existing = await tx.projectMember.findUnique({
        where: {
          projectId_employeeId: {
            projectId,
            employeeId,
          },
        },
        select: { id: true },
      });

      if (!existing) {
        throw new NotFoundException(ErrorCode.PROJECT_MEMBER_NOT_FOUND);
      }

      await tx.projectMember.delete({
        where: {
          projectId_employeeId: {
            projectId,
            employeeId,
          },
        },
      });

      await record(tx, actor, 'project.removeMember', { projectId, employeeId }, null, 'p:' + projectId);
      return { success: true };
    });
  }

  findAll(workspaceId: string) {
    return this.prisma.project.findMany({
      where: { workspaceId },
      include: {
        teamTemplate: {
          select: {
            id: true,
            name: true,
          },
        },
        _count: {
          select: { assignments: true },
        },
      },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async findOne(workspaceId: string, id: string, includeFinancials = true) {
    const [project] = await this.details(workspaceId, { id }, includeFinancials);
    if (!project) throw new NotFoundException(ErrorCode.PROJECT_NOT_FOUND);
    return project;
  }

  yearDetails(workspaceId: string, year: number, includeFinancials: boolean) {
    return this.details(
      workspaceId,
      {
        startDate: { lt: new Date(Date.UTC(year + 1, 0, 1)) },
        endDate: { gte: new Date(Date.UTC(year, 0, 1)) },
      },
      includeFinancials,
    );
  }

  private async details(workspaceId: string, where: Prisma.ProjectWhereInput, includeFinancials: boolean) {
    const projects = await this.prisma.project.findMany({
      where: { ...where, workspaceId },
      include: PROJECT_DETAIL_INCLUDE,
    });
    if (!projects.length) return [];
    const assignments = projects.flatMap((project) => project.assignments);
    const roleIds = [...new Set(assignments.map((entry) => entry.employee.roleId))];
    const employeeIds = [...new Set(assignments.map((entry) => entry.employeeId))];
    const rangeStart = assignments.reduce(
      (date, a) => (a.assignmentStartDate < date ? a.assignmentStartDate : date),
      projects[0].startDate,
    );
    const rangeEnd = assignments.reduce(
      (date, a) => (a.assignmentEndDate > date ? a.assignmentEndDate : date),
      projects[0].endDate,
    );
    const [rates, vacations, calendarDays] = await Promise.all([
      includeFinancials
        ? this.prisma.costRate.findMany({
            where: {
              workspaceId,
              AND: [
                {
                  OR: [{ employeeId: { in: employeeIds } }, { roleId: { in: roleIds } }],
                },
                { validFrom: { lte: rangeEnd } },
                {
                  OR: [{ validTo: null }, { validTo: { gte: rangeStart } }],
                },
              ],
            },
            orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }],
          })
        : [],
      this.prisma.vacation.findMany({
        where: {
          workspaceId,
          employeeId: { in: employeeIds },
          startDate: { lte: rangeEnd },
          endDate: { gte: rangeStart },
        },
        select: {
          employeeId: true,
          startDate: true,
          endDate: true,
        },
      }),
      this.prisma.calendarDay.findMany({
        where: {
          date: {
            gte: this.startOfUtcDay(rangeStart),
            lte: this.startOfUtcDay(rangeEnd),
          },
        },
        select: {
          date: true,
          isWorkingDay: true,
        },
      }),
    ]);

    const calendarFor = createCostCalendar(rates, vacations, calendarDays);

    return projects.map((project) => {
      let totalPlannedHours = 0;
      let totalActualHours = 0;
      const amounts = new Map<string, { planned: number; actual: number }>();
      let missingRateDays = 0;
      let missingRateHours = 0;

      for (const assignment of project.assignments) {
        const start = this.startOfUtcDay(assignment.assignmentStartDate).getTime();
        const end = this.startOfUtcDay(assignment.assignmentEndDate).getTime();
        const fixedDailyHours =
          assignment.plannedHoursPerDay !== null ? Number(assignment.plannedHoursPerDay) : null;
        const resolveLoadPercent = createAssignmentLoadPercentResolver(assignment);

        const capacity = Number(assignment.employee.defaultCapacityHoursPerDay);
        const getDay = calendarFor(assignment.employeeId, assignment.employee.roleId);
        for (let time = start; time <= end; time += DAY_MS) {
          if (!employed(assignment.employee, time)) continue;
          const day = getDay(time);
          const loadPercent = resolveLoadPercent(day.date);
          const dailyHours = fixedDailyHours !== null ? fixedDailyHours : (capacity * loadPercent) / 100;
          if (!Number.isFinite(dailyHours) || (dailyHours <= 0 && loadPercent <= 0)) {
            continue;
          }

          if (day.working) {
            totalPlannedHours += dailyHours;
            if (!day.onVacation) totalActualHours += dailyHours;
          }

          if (!includeFinancials) continue;
          if (!day.currency) {
            if (day.working && dailyHours > 0) {
              missingRateDays += 1;
              missingRateHours += dailyHours;
            }
            continue;
          }
          if (day.monthlyDailyRate == null && !day.working) continue;
          const cost =
            day.monthlyDailyRate == null
              ? dailyHours * (day.hourlyRate ?? 0)
              : (day.monthlyDailyRate * loadPercent) / 100;
          let amount = amounts.get(day.currency);
          if (!amount) {
            amount = { planned: 0, actual: 0 };
            amounts.set(day.currency, amount);
          }
          amount.planned += cost;
          if (!day.onVacation) amount.actual += cost;
        }
      }

      const totalLostHours = Math.max(0, totalPlannedHours - totalActualHours);
      const hours = {
        totalPlannedHours: Number(totalPlannedHours.toFixed(2)),
        totalActualHours: Number(totalActualHours.toFixed(2)),
        totalLostHours: Number(totalLostHours.toFixed(2)),
      };
      if (!includeFinancials) return { ...project, hours };
      const byCurrency = Array.from(amounts, ([currency, amount]) => ({
        currency,
        totalPlannedCost: Number(amount.planned.toFixed(2)),
        totalActualCost: Number(amount.actual.toFixed(2)),
        totalLostCost: Number((amount.planned - amount.actual).toFixed(2)),
      }));
      const single = byCurrency.length <= 1;

      return {
        ...project,
        hours,
        costSummary: {
          ...hours,
          totalPlannedCost: single ? (byCurrency[0]?.totalPlannedCost ?? 0) : null,
          totalActualCost: single ? (byCurrency[0]?.totalActualCost ?? 0) : null,
          totalLostCost: single ? (byCurrency[0]?.totalLostCost ?? 0) : null,
          currency: single ? (byCurrency[0]?.currency ?? 'RUB') : null,
          byCurrency,
          missingRateDays,
          missingRateHours: Number(missingRateHours.toFixed(2)),
        },
      };
    });
  }

  async update(actor: Actor, id: string, dto: UpdateProjectDto, version: number) {
    const { workspaceId } = actor;
    return planWrite(this.prisma, actor, async (tx) => {
      if (dto.teamTemplateId) await this.ensureTeamTemplateExists(tx, workspaceId, dto.teamTemplateId);
      const current = await tx.project.findFirst({
        where: { id, workspaceId },
        include: { assignments: !!dto.shiftAssignments },
      });
      if (!current) return conflict(null);
      checkVersion(current, version);
      const startDate = dto.startDate ? new Date(dto.startDate) : current.startDate;
      const endDate = dto.endDate ? new Date(dto.endDate) : current.endDate;
      this.ensureDateRange(startDate, endDate);
      const shift = startDate.getTime() - current.startDate.getTime();
      if (dto.shiftAssignments && shift) {
        const assignments = current.assignments;
        for (const assignment of assignments) {
          const shifted = (date: Date) => new Date(date.getTime() + shift);
          const profile = assignment.loadProfile as {
            mode?: string;
            points?: { date: string; value: number }[];
          } | null;
          const loadProfile =
            profile?.mode === 'curve' && Array.isArray(profile.points)
              ? {
                  ...profile,
                  points: profile.points.map((p) => ({ ...p, date: shifted(new Date(p.date)).toISOString() })),
                }
              : undefined;
          await tx.projectAssignment.update({
            where: { id: assignment.id },
            data: {
              assignmentStartDate: shifted(assignment.assignmentStartDate),
              assignmentEndDate: shifted(assignment.assignmentEndDate),
              loadProfile,
            },
          });
        }
      }
      const result = await tx.project.update({
        include: { assignments: !!dto.shiftAssignments },
        where: { id },
        data: {
          code: dto.code,
          name: dto.name,
          description: dto.description,
          status: dto.status,
          priority: dto.priority,
          startDate,
          endDate,
          links: dto.links,
          teamTemplateId: dto.teamTemplateId === undefined ? undefined : dto.teamTemplateId || null,
        },
      });
      await record(
        tx,
        actor,
        dto.shiftAssignments ? 'project.shift' : 'project.update',
        current,
        result,
        'p:' + id,
      );
      return result;
    }).catch((error) => this.handlePrismaError(error));
  }

  async remove(actor: Actor, id: string, version: number) {
    return planWrite(this.prisma, actor, async (tx) => {
      const row = await tx.project.findFirst({ where: { id, workspaceId: actor.workspaceId }, include: children });
      if (!row) return conflict(null);
      checkVersion(row, version);
      await record(tx, actor, 'project.delete', row, null, 'p:' + id);
      return tx.project.delete({ where: { id, version } });
    });
  }

  async copy(actor: Actor, sourceProjectId: string, name?: string) {
    const { workspaceId } = actor;
    return planWrite(this.prisma, actor, async (tx) => {
      const source = await tx.project.findFirst({
        where: {
          id: sourceProjectId,
          workspaceId,
        },
        include: {
          budgetLimits: true,
          members: {
            select: {
              employeeId: true,
            },
          },
          assignments: {
            select: {
              employeeId: true,
              assignmentStartDate: true,
              assignmentEndDate: true,
              allocationPercent: true,
              loadProfile: true,
              plannedHoursPerDay: true,
              roleOnProject: true,
            },
          },
        },
      });

      if (!source) {
        throw new NotFoundException(ErrorCode.PROJECT_NOT_FOUND);
      }

      const copiedCode = await this.nextCopiedProjectCode(tx, workspaceId, source.code);
      const copiedName = name?.trim() ? name.trim() : `${source.name} copy`;

      const project = await tx.project.create({
        data: {
          workspaceId,
          code: copiedCode,
          name: copiedName,
          description: source.description,
          status: source.status,
          priority: source.priority,
          budgetLimits: { create: source.budgetLimits.map(({ year, amount }) => ({ year, amount })) },
          startDate: source.startDate,
          endDate: source.endDate,
          links: this.toPrismaJsonInput(source.links),
          teamTemplateId: source.teamTemplateId,
        },
      });

      if (source.members.length > 0) {
        await tx.projectMember.createMany({
          data: source.members.map((member) => ({
            projectId: project.id,
            employeeId: member.employeeId,
          })),
        });
      }

      if (source.assignments.length > 0) {
        await tx.projectAssignment.createMany({
          data: source.assignments.map((assignment) => ({
            projectId: project.id,
            employeeId: assignment.employeeId,
            assignmentStartDate: assignment.assignmentStartDate,
            assignmentEndDate: assignment.assignmentEndDate,
            allocationPercent: assignment.allocationPercent,
            loadProfile: this.toPrismaJsonInput(assignment.loadProfile),
            plannedHoursPerDay: assignment.plannedHoursPerDay,
            roleOnProject: assignment.roleOnProject,
          })),
        });
      }

      const result = await tx.project.findUniqueOrThrow({ where: { id: project.id } });
      await record(tx, actor, 'project.copy', null, result, 'p:' + project.id);
      return result;
    });
  }
}
