import { Injectable } from '@nestjs/common';
import { getAverageAssignmentLoadPercent } from '../common/load-profile.utils';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class TimelineService {
  constructor(private readonly prisma: PrismaService) {}

  async getYearTimeline(workspaceId: string, year: number) {
    const yearStart = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
    const yearEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59));

    const projects = await this.prisma.project.findMany({
      where: {
        workspaceId,
        startDate: { lte: yearEnd },
        endDate: { gte: yearStart },
      },
      include: {
        assignments: {
          select: {
            id: true,
            employee: {
              select: {
                id: true,
                fullName: true,
                defaultCapacityHoursPerDay: true,
              },
            },
            allocationPercent: true,
            loadProfile: true,
            assignmentStartDate: true,
            assignmentEndDate: true,
            plannedHoursPerDay: true,
          },
        },
      },
      orderBy: { startDate: 'asc' },
    });

    return projects.map((project) => {
      let totalAllocationPercent = 0;
      let totalPlannedHoursPerDay = 0;
      for (const assignment of project.assignments) {
        const average = getAverageAssignmentLoadPercent(assignment);
        totalAllocationPercent += average;
        totalPlannedHoursPerDay += assignment.plannedHoursPerDay !== null
          ? Number(assignment.plannedHoursPerDay)
          : Number(assignment.employee.defaultCapacityHoursPerDay) * average / 100;
      }

      return {
        id: project.id, version: project.version,
        code: project.code,
        name: project.name,
        status: project.status,
        priority: project.priority,
        startDate: project.startDate,
        endDate: project.endDate,
        assignmentsCount: project.assignments.length,
        totalAllocationPercent,
        totalPlannedHoursPerDay: Number(totalPlannedHoursPerDay.toFixed(2)),
      };
    });
  }
}
