import { createAssignmentLoadPercentResolver } from '@projo/shared';
import type { AssignmentItem } from '../../api/client';

const dayMs = 86_400_000;

export type ProjectShare = {
  start: number;
  end: number;
  left: string;
  width: string;
  percent: number | null;
};

export function aggregateTimelineLoad(
  assignments: AssignmentItem[],
  year: number,
  workingDays: boolean[],
  filter: Set<string> | null,
) {
  const first = Date.UTC(year, 0, 1);
  const dates = workingDays.map((_, i) => new Date(first + i * dayMs));
  const rawTotals = workingDays.map(() => 0);
  const companyTotals = workingDays.map(() => 0);
  const projectTotals = new Map<string, number[]>();

  for (const assignment of assignments) {
    const start = Math.max(0, Math.floor((Date.parse(assignment.assignmentStartDate) - first) / dayMs));
    const end = Math.min(dates.length - 1, Math.floor((Date.parse(assignment.assignmentEndDate) - first) / dayMs));
    if (end < start) continue;
    const resolve = createAssignmentLoadPercentResolver(assignment);
    const included = !filter || filter.has(assignment.employeeId);
    const totals = projectTotals.get(assignment.projectId) ?? workingDays.map(() => 0);
    projectTotals.set(assignment.projectId, totals);
    for (let i = start; i <= end; i++) {
      if (!workingDays[i]) continue;
      const load = resolve(dates[i]);
      if (!Number.isFinite(load) || load <= 0) continue;
      // The bench filter only changes the overview, never a project's share of the company.
      if (included) rawTotals[i] += load;
      companyTotals[i] += load;
      totals[i] += load;
    }
  }

  const projectShares = new Map<string, ProjectShare[]>();
  const emptyShares: ProjectShare[] = [];
  // Reuse the overview's calendar boundaries. Sum loads before dividing so busy days carry more weight.
  function addPeriod(start: number, endExclusive: number) {
    const period = {
      start: dates[start].getTime(),
      end: dates[endExclusive - 1].getTime(),
      left: (100 * start) / dates.length + '%',
      width: (100 * (endExclusive - start)) / dates.length + '%',
    };
    const sum = (values: number[]) => {
      let total = 0;
      for (let i = start; i < endExclusive; i++) total += values[i];
      return total;
    };
    const company = sum(companyTotals);
    emptyShares.push({ ...period, percent: company ? 0 : null });
    for (const [id, totals] of projectTotals) {
      const shares = projectShares.get(id) ?? [];
      shares.push({ ...period, percent: company ? (100 * sum(totals)) / company : null });
      projectShares.set(id, shares);
    }
  }

  return { rawTotals, addPeriod, projectShares, emptyShares };
}
