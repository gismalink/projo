import type { AssignmentItem } from '../../api/client';

const dayMs = 86_400_000;

// Dates are inclusive in the plan. The right edge of the scale is January 1 of the following year.
export function yearRangeStyle(year: number, from: string, to: string) {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const first = Math.max(start, Math.floor(Date.parse(from) / dayMs) * dayMs);
  const afterLast = Math.min(end, (Math.floor(Date.parse(to) / dayMs) + 1) * dayMs);
  if (!(first < afterLast)) return { display: 'none', left: '0%', width: '0%' };
  return {
    left: `${100 * (first - start) / (end - start)}%`,
    width: `${100 * (afterLast - first) / (end - start)}%`,
  };
}

type AssignmentDates = Pick<
  AssignmentItem,
  'assignmentStartDate' | 'assignmentEndDate' | 'allocationPercent' | 'loadProfile'
>;

export function assignedRange(assignments: AssignmentDates[]) {
  let first = Infinity;
  let last = -Infinity;
  for (const assignment of assignments) {
    const profile = assignment.loadProfile;
    const points = profile?.mode === 'curve' ? profile.points : undefined;
    let start = Date.parse(assignment.assignmentStartDate);
    let end = Date.parse(assignment.assignmentEndDate);
    if (points && points.length >= 2) {
      // Removing an outer column leaves zero points in the profile. Between a zero
      // and a positive point, linear interpolation starts on the day after zero.
      const left = points.findIndex(point => point.value > 0);
      if (left < 0) continue;
      let right = points.length - 1;
      while (right > left && points[right].value <= 0) right--;
      if (left > 0) start = Date.parse(points[left - 1].date) + dayMs;
      if (right < points.length - 1) end = Date.parse(points[right + 1].date) - dayMs;
    } else if (!(Number(assignment.allocationPercent) > 0)) {
      continue;
    }
    first = Math.min(first, Math.floor(start / dayMs) * dayMs);
    last = Math.max(last, Math.floor(end / dayMs) * dayMs);
  }
  if (!(first <= last)) return null;
  return { startIso: new Date(first).toISOString(), endIso: new Date(last).toISOString() };
}

export function fitPlanDates(
  plan: { startDate: string; endDate: string },
  fact: { startIso: string; endIso: string },
  side: 'left' | 'right' | 'both',
) {
  const start = side === 'right' ? plan.startDate : fact.startIso;
  const end = side === 'left' ? plan.endDate : fact.endIso;
  if (Date.parse(start) > Date.parse(end)) return null;
  if (start.slice(0, 10) === plan.startDate.slice(0, 10) && end.slice(0, 10) === plan.endDate.slice(0, 10)) return null;
  return { start, end };
}
