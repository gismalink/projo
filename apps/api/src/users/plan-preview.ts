import { createAssignmentLoadPercentResolver, startOfUtcDay } from '../common/load-profile.utils';

type PlanProject = {
  startDate: Date;
  endDate: Date;
  assignments: Array<{
    employeeId: string;
    assignmentStartDate: Date;
    assignmentEndDate: Date;
    allocationPercent: unknown;
    loadProfile?: unknown;
  }>;
};

export function selectPreviewYear(projects: PlanProject[], currentYear: number): number {
  let projectYear: number | undefined;
  let assignmentYear: number | undefined;
  function nearest(previous: number | undefined, start: Date, end: Date) {
    const year = Math.max(start.getUTCFullYear(), Math.min(currentYear, end.getUTCFullYear()));
    if (previous === undefined) return year;
    const distance = Math.abs(year - currentYear) - Math.abs(previous - currentYear);
    return distance < 0 || (distance === 0 && year > previous) ? year : previous;
  }
  for (const project of projects) {
    projectYear = nearest(projectYear, project.startDate, project.endDate);
    for (const assignment of project.assignments) {
      assignmentYear = nearest(assignmentYear, assignment.assignmentStartDate, assignment.assignmentEndDate);
    }
  }
  return assignmentYear ?? projectYear ?? currentYear;
}

export function buildPlanPreview(projects: PlanProject[], previewYear: number, employeeCount: number, calendar: Map<number, boolean>) {
  const dayMs = 86_400_000;
  const start = Date.UTC(previewYear, 0, 1);
  const end = Date.UTC(previewYear + 1, 0, 1);
  const days = Array.from({ length: (end - start) / dayMs }, (_, index) => {
    const date = new Date(start + index * dayMs);
    const weekday = date.getUTCDay();
    return { date, working: calendar.get(date.getTime()) ?? (weekday !== 0 && weekday !== 6), load: 0 };
  });
  const assigned = new Set<string>();
  for (const project of projects) {
    for (const assignment of project.assignments) {
      const first = Math.max(0, (startOfUtcDay(assignment.assignmentStartDate).getTime() - start) / dayMs);
      const last = Math.min(days.length - 1, (startOfUtcDay(assignment.assignmentEndDate).getTime() - start) / dayMs);
      if (first > last) continue;
      assigned.add(assignment.employeeId);
      const resolve = createAssignmentLoadPercentResolver(assignment);
      for (let index = first; index <= last; index++) {
        const day = days[index];
        if (day.working) day.load += resolve(day.date);
      }
    }
  }
  const capacity = Math.max(1, employeeCount, assigned.size);
  const workingDays = days.filter(day => day.working);
  function summarize(period: typeof days) {
    const loads = period.map(day => day.load / capacity);
    const avg = loads.reduce((sum, load) => sum + load, 0) / Math.max(1, loads.length);
    return { avgAllocationPercent: Number(avg.toFixed(1)), peakAllocationPercent: Number(Math.max(0, ...loads).toFixed(1)) };
  }
  const year = summarize(workingDays);
  return {
    previewYear, hasAssignments: assigned.size > 0, projectsCount: projects.length,
    totalAllocationPercent: year.avgAllocationPercent, peakAllocationPercent: year.peakAllocationPercent,
    monthlyLoadStats: Array.from({ length: 12 }, (_, index) => ({
      month: index + 1, ...summarize(workingDays.filter(day => day.date.getUTCMonth() === index)),
    })),
  };
}
