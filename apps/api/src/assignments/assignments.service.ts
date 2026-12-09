import { changeColumn, periodValues } from '@projo/shared';
import { Actor, checkVersion, conflict, planWrite, record, Tx } from '../collaboration/write';
import { getAverageAssignmentLoadPercent } from '../common/load-profile.utils';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '../common/error-codes';
import { PrismaService } from '../common/prisma.service';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { AssignmentLoadProfileDto, AssignmentLoadProfileModeValue } from './dto/load-profile.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';

type AssignmentLoadProfilePoint = {
  date: string;
  value: number;
};

type AssignmentLoadProfile = {
  mode: AssignmentLoadProfileModeValue;
  points?: AssignmentLoadProfilePoint[];
};

@Injectable()
export class AssignmentsService {
  constructor(private readonly prisma: PrismaService) {}

  private async getWorkspaceScope(
    workspaceId: string,
    db: Tx,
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

  private async ensureEmployeeInWorkspaceScope(workspaceId: string, employeeId: string, db: Tx) {
    const scope = await this.getWorkspaceScope(workspaceId, db);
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

  private calculateCurveAveragePercent(
    profile: AssignmentLoadProfile,
    assignmentStartDate: Date,
    assignmentEndDate: Date,
  ): number {
    const average = getAverageAssignmentLoadPercent({
      assignmentStartDate,
      assignmentEndDate,
      loadProfile: profile,
      allocationPercent: 100,
    });
    return Number(average.toFixed(2));
  }

  private ensureValidLoadProfilePointDate(pointDate: string): Date {
    const parsed = new Date(pointDate);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(ErrorCode.ASSIGNMENT_LOAD_PROFILE_INVALID);
    }
    return parsed;
  }

  private toUtcDayTimestamp(value: Date): number {
    return Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  }

  private normalizeLoadProfile(
    loadProfile: AssignmentLoadProfileDto | undefined,
    assignmentStartDate: Date,
    assignmentEndDate: Date,
  ): AssignmentLoadProfile | undefined {
    if (loadProfile === undefined) {
      return undefined;
    }

    if (loadProfile.mode === 'flat') {
      return { mode: 'flat' };
    }

    const points = loadProfile.points ?? [];
    if (points.length < 2) {
      throw new BadRequestException(ErrorCode.ASSIGNMENT_LOAD_PROFILE_INVALID);
    }

    const normalizedPoints: AssignmentLoadProfilePoint[] = [];
    let previousTimestamp = Number.NEGATIVE_INFINITY;
    for (const point of points) {
      const pointDate = this.ensureValidLoadProfilePointDate(point.date);
      const pointTimestamp = pointDate.getTime();
      if (pointTimestamp < assignmentStartDate.getTime() || pointTimestamp > assignmentEndDate.getTime()) {
        throw new BadRequestException(ErrorCode.ASSIGNMENT_LOAD_PROFILE_INVALID);
      }
      if (pointTimestamp <= previousTimestamp) {
        throw new BadRequestException(ErrorCode.ASSIGNMENT_LOAD_PROFILE_INVALID);
      }

      previousTimestamp = pointTimestamp;
      normalizedPoints.push({
        date: pointDate.toISOString(),
        value: Number(point.value),
      });
    }

    const assignmentStartDay = this.toUtcDayTimestamp(assignmentStartDate);
    const assignmentEndDay = this.toUtcDayTimestamp(assignmentEndDate);
    const firstPointDay = normalizedPoints[0]
      ? this.toUtcDayTimestamp(this.ensureValidLoadProfilePointDate(normalizedPoints[0].date))
      : Number.NaN;
    const lastPointDay = normalizedPoints[normalizedPoints.length - 1]
      ? this.toUtcDayTimestamp(
          this.ensureValidLoadProfilePointDate(normalizedPoints[normalizedPoints.length - 1].date),
        )
      : Number.NaN;

    if (firstPointDay !== assignmentStartDay) {
      throw new BadRequestException(ErrorCode.ASSIGNMENT_LOAD_PROFILE_INVALID);
    }
    if (lastPointDay !== assignmentEndDay) {
      throw new BadRequestException(ErrorCode.ASSIGNMENT_LOAD_PROFILE_INVALID);
    }

    normalizedPoints[0].date = assignmentStartDate.toISOString();
    normalizedPoints[normalizedPoints.length - 1].date = assignmentEndDate.toISOString();

    return {
      mode: 'curve',
      points: normalizedPoints,
    };
  }

  private readStoredLoadProfile(loadProfile: unknown): AssignmentLoadProfile | null {
    if (!loadProfile || typeof loadProfile !== 'object') {
      return null;
    }

    const profile = loadProfile as {
      mode?: unknown;
      points?: unknown;
    };

    if (profile.mode === 'flat') {
      return { mode: 'flat' };
    }

    if (profile.mode !== 'curve' || !Array.isArray(profile.points)) {
      return null;
    }

    const points = profile.points
      .map((point) => {
        if (!point || typeof point !== 'object') return null;
        const candidate = point as { date?: unknown; value?: unknown };
        if (typeof candidate.date !== 'string' || typeof candidate.value !== 'number') return null;
        return {
          date: candidate.date,
          value: candidate.value,
        };
      })
      .filter((point): point is AssignmentLoadProfilePoint => point !== null);

    if (points.length < 2) {
      return null;
    }

    return {
      mode: 'curve',
      points,
    };
  }

  private scaleCurveProfilePointsToRange(params: {
    profile: AssignmentLoadProfile;
    previousStart: Date;
    previousEnd: Date;
    nextStart: Date;
    nextEnd: Date;
  }): AssignmentLoadProfile | undefined {
    const { profile, previousStart, previousEnd, nextStart, nextEnd } = params;
    if (profile.mode !== 'curve' || !profile.points || profile.points.length < 2) {
      return undefined;
    }

    const previousSpanMs = previousEnd.getTime() - previousStart.getTime();
    const nextSpanMs = nextEnd.getTime() - nextStart.getTime();
    if (previousSpanMs <= 0 || nextSpanMs <= 0) {
      throw new BadRequestException(ErrorCode.ASSIGNMENT_LOAD_PROFILE_INVALID);
    }

    const scaledPoints: AssignmentLoadProfilePoint[] = profile.points.map((point, index) => {
      if (index === 0) {
        return { date: nextStart.toISOString(), value: point.value };
      }
      if (index === profile.points!.length - 1) {
        return { date: nextEnd.toISOString(), value: point.value };
      }

      const sourcePointDate = this.ensureValidLoadProfilePointDate(point.date);
      const ratio = (sourcePointDate.getTime() - previousStart.getTime()) / previousSpanMs;
      const scaledTimestamp = nextStart.getTime() + ratio * nextSpanMs;
      return {
        date: new Date(scaledTimestamp).toISOString(),
        value: point.value,
      };
    });

    return this.normalizeLoadProfile(
      {
        mode: 'curve',
        points: scaledPoints,
      },
      nextStart,
      nextEnd,
    );
  }

  private ensureDateRange(startDate: Date, endDate: Date) {
    if (endDate < startDate) {
      throw new BadRequestException(ErrorCode.ASSIGNMENT_DATE_RANGE_INVALID);
    }
  }

  private async ensureUniqueEmployeeInProject(
    db: Tx,
    params: {
      projectId: string;
      employeeId: string;
      excludeAssignmentId?: string;
    },
  ) {
    const duplicate = await db.projectAssignment.findFirst({
      where: {
        projectId: params.projectId,
        employeeId: params.employeeId,
        id: params.excludeAssignmentId ? { not: params.excludeAssignmentId } : undefined,
      },
      select: { id: true },
    });

    if (duplicate) {
      throw new ConflictException(ErrorCode.ASSIGNMENT_EMPLOYEE_ALREADY_IN_PROJECT);
    }
  }

  async create(actor: Actor, dto: CreateAssignmentDto) {
    const { workspaceId } = actor;
    return planWrite(this.prisma, actor, async (tx) => {
      const startDate = new Date(dto.assignmentStartDate);
      const endDate = new Date(dto.assignmentEndDate);
      const requestedAllocationPercent = dto.allocationPercent ?? 100;
      this.ensureDateRange(startDate, endDate);
      const normalizedLoadProfile = this.normalizeLoadProfile(dto.loadProfile, startDate, endDate);
      const allocationPercent =
        normalizedLoadProfile?.mode === 'curve'
          ? this.calculateCurveAveragePercent(normalizedLoadProfile, startDate, endDate)
          : requestedAllocationPercent;

      const project = await tx.project.findFirst({ where: { id: dto.projectId, workspaceId } });
      if (!project) {
        throw new NotFoundException(ErrorCode.PROJECT_NOT_FOUND);
      }

      await this.ensureEmployeeInWorkspaceScope(workspaceId, dto.employeeId, tx);

      await this.ensureUniqueEmployeeInProject(tx, {
        projectId: dto.projectId,
        employeeId: dto.employeeId,
      });

      const result = await tx.projectAssignment.create({
        data: {
          projectId: dto.projectId,
          employeeId: dto.employeeId,
          assignmentStartDate: startDate,
          assignmentEndDate: endDate,
          allocationPercent,
          loadProfile: normalizedLoadProfile,
          plannedHoursPerDay: dto.plannedHoursPerDay,
          roleOnProject: dto.roleOnProject,
        },
        include: {
          employee: {
            include: { role: true },
          },
          project: true,
        },
      });
      const { employee: _employee, project: _project, ...after } = result;
      await record(tx, actor, 'assignment.create', null, after, 'a:' + result.id, {id:project.id,before:project.version,after:_project.version});
      return result;
    });
  }

  findAll(workspaceId: string) {
    return this.prisma.projectAssignment.findMany({
      where: {
        project: {
          workspaceId,
        },
      },
      include: {
        employee: {
          include: { role: true },
        },
        project: true,
      },
      orderBy: { assignmentStartDate: 'asc' },
    });
  }

  async findOne(workspaceId: string, id: string) {
    const assignment = await this.prisma.projectAssignment.findFirst({
      where: {
        id,
        project: {
          workspaceId,
        },
      },
      include: {
        employee: {
          include: { role: true },
        },
        project: true,
      },
    });

    if (!assignment) {
      throw new NotFoundException(ErrorCode.ASSIGNMENT_NOT_FOUND);
    }

    return assignment;
  }

  async update(actor: Actor, id: string, dto: UpdateAssignmentDto, version: number) {
    const { workspaceId } = actor;
    return planWrite(this.prisma, actor, async (tx) => {
      const existing = await tx.projectAssignment.findFirst({ where: { id, project: { workspaceId } } });
      if (!existing) return conflict(null);
      const column = dto.column;
      if (column) {
        const { start, end, expected, value } = column;
        const day = 86400000;
        if (
          Object.entries(dto).some(([k, v]) => k !== 'column' && v !== undefined) ||
          start % day ||
          end % day ||
          end < start ||
          end - start >= 31 * day ||
          start < Date.UTC(1900, 0) ||
          end >= Date.UTC(2201, 0) ||
          !Number.isInteger(version)
        )
          throw new BadRequestException('Некорректный период');
        const source = {
          ...existing,
          assignmentStartDate: existing.assignmentStartDate.toISOString(),
          assignmentEndDate: existing.assignmentEndDate.toISOString(),
          allocationPercent: Number(existing.allocationPercent),
        };
        const actual = periodValues(source, start, end);
        if (
          existing.version !== version &&
          (expected.length !== actual.length || actual.some((v, i) => v !== expected[i]))
        )
          return conflict(existing);
        if (existing.version !== version) {
          // A matching percentage alone cannot distinguish a moved/recreated row.
          // Only rebase across a continuous chain of other column edits.
          const history = await tx.planChange.findMany({
            where: {
              workspaceId,
              operation: 'assignment.column',
              details: { path: ['target'], equals: 'a:' + id },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 100,
            select: { details: true },
          });
          let cursor = existing.version;
          const previous = new Map(
            history.map(({ details }) => {
              const item = details as unknown as { before: { version: number }; after: { version: number } };
              return [item.after.version, item.before.version];
            }),
          );
          while (cursor > version && previous.has(cursor)) cursor = previous.get(cursor)!;
          if (cursor !== version) return conflict(existing);
        }
        dto = changeColumn(source, column, value) as UpdateAssignmentDto;
      } else checkVersion(existing, version);

      const nextStart = dto.assignmentStartDate ? new Date(dto.assignmentStartDate) : existing.assignmentStartDate;
      const nextEnd = dto.assignmentEndDate ? new Date(dto.assignmentEndDate) : existing.assignmentEndDate;
      this.ensureDateRange(nextStart, nextEnd);
      const hasDateRangeChanges =
        nextStart.getTime() !== existing.assignmentStartDate.getTime() ||
        nextEnd.getTime() !== existing.assignmentEndDate.getTime();

      const projectId = dto.projectId ?? existing.projectId;
      const employeeId = dto.employeeId ?? existing.employeeId;
      const project = await tx.project.findFirst({ where: { id: projectId, workspaceId } });
      if (!project) {
        throw new NotFoundException(ErrorCode.PROJECT_NOT_FOUND);
      }

      await this.ensureEmployeeInWorkspaceScope(workspaceId, employeeId, tx);

      await this.ensureUniqueEmployeeInProject(tx, {
        projectId,
        employeeId,
        excludeAssignmentId: id,
      });

      const normalizedExplicitLoadProfile = this.normalizeLoadProfile(dto.loadProfile, nextStart, nextEnd);
      const storedLoadProfile = this.readStoredLoadProfile(existing.loadProfile);
      const scaledLoadProfile =
        dto.loadProfile === undefined && hasDateRangeChanges && storedLoadProfile
          ? this.scaleCurveProfilePointsToRange({
              profile: storedLoadProfile,
              previousStart: existing.assignmentStartDate,
              previousEnd: existing.assignmentEndDate,
              nextStart,
              nextEnd,
            })
          : undefined;
      const nextLoadProfile = dto.loadProfile !== undefined ? normalizedExplicitLoadProfile : scaledLoadProfile;
      const effectiveLoadProfileForAllocation =
        nextLoadProfile ?? (dto.loadProfile === undefined ? (storedLoadProfile ?? undefined) : undefined);
      const nextAllocationPercent =
        effectiveLoadProfileForAllocation?.mode === 'curve'
          ? this.calculateCurveAveragePercent(effectiveLoadProfileForAllocation, nextStart, nextEnd)
          : dto.allocationPercent;

      const result = await tx.projectAssignment.update({
        where: { id, version: existing.version },
        data: {
          projectId: dto.projectId,
          employeeId: dto.employeeId,
          assignmentStartDate: dto.assignmentStartDate ? new Date(dto.assignmentStartDate) : undefined,
          assignmentEndDate: dto.assignmentEndDate ? new Date(dto.assignmentEndDate) : undefined,
          allocationPercent: nextAllocationPercent,
          loadProfile: nextLoadProfile,
          plannedHoursPerDay: dto.plannedHoursPerDay,
          roleOnProject: dto.roleOnProject,
        },
        include: {
          employee: {
            include: { role: true },
          },
          project: true,
        },
      });
      const { employee: _employee, project: _project, ...after } = result;
      await record(
        tx,
        actor,
        column ? 'assignment.column' : 'assignment.update',
        existing,
        after,
        'a:' + result.id,
        existing.projectId===project.id ? {id:project.id,before:project.version,after:_project.version}:undefined,
      );
      return result;
    });
  }

  async remove(actor: Actor, id: string, version: number) {
    return planWrite(this.prisma, actor, async (tx) => {
      const row = await tx.projectAssignment.findFirst({
        where: { id, project: { workspaceId: actor.workspaceId } },
      });
      if (!row) return conflict(null);
      checkVersion(row, version);
      const parent=()=>tx.project.findUniqueOrThrow({where:{id:row.projectId},select:{version:true}});
      const before=(await parent()).version;
      const result=await tx.projectAssignment.delete({where:{id,version}});
      await record(tx,actor,'assignment.delete',row,null,'a:'+id,{id:row.projectId,before,after:(await parent()).version});
      return result;
    });
  }
}
