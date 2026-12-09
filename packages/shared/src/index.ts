type AssignmentLoadPoint = {
  dateMs: number;
  value: number;
};

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export function createAssignmentLoadPercentResolver(assignment: {
  allocationPercent: unknown;
  loadProfile?: unknown;
}): (date: Date) => number {
  const fallback = clampPercent(Number(assignment.allocationPercent));
  const profile = assignment.loadProfile;
  if (!profile || typeof profile !== 'object') {
    return () => fallback;
  }

  const candidate = profile as { mode?: unknown; points?: unknown };
  if (candidate.mode !== 'curve' || !Array.isArray(candidate.points) || candidate.points.length < 2) {
    return () => fallback;
  }

  const points = candidate.points
    .map((point) => {
      if (!point || typeof point !== 'object') return null;
      const typedPoint = point as { date?: unknown; value?: unknown };
      if (typeof typedPoint.date !== 'string') return null;
      const date = new Date(typedPoint.date);
      const value = Number(typedPoint.value);
      if (Number.isNaN(date.getTime()) || !Number.isFinite(value)) return null;
      return {
        dateMs: startOfUtcDay(date).getTime(),
        value: clampPercent(value),
      } satisfies AssignmentLoadPoint;
    })
    .filter((point): point is AssignmentLoadPoint => Boolean(point))
    .sort((left, right) => left.dateMs - right.dateMs);

  if (points.length < 2) {
    return () => fallback;
  }

  return (date: Date) => {
    const dateMs = Math.floor(date.getTime() / 86_400_000) * 86_400_000;
    if (dateMs <= points[0].dateMs) return points[0].value;
    if (dateMs >= points[points.length - 1].dateMs) return points[points.length - 1].value;

    for (let index = 0; index < points.length - 1; index += 1) {
      const start = points[index];
      const end = points[index + 1];
      if (dateMs < start.dateMs || dateMs > end.dateMs) continue;
      const span = end.dateMs - start.dateMs;
      if (span <= 0) return start.value;
      const ratio = (dateMs - start.dateMs) / span;
      return start.value + (end.value - start.value) * ratio;
    }

    return fallback;
  };
}

export function getAverageAssignmentLoadPercent(assignment: {
  assignmentStartDate: Date;
  assignmentEndDate: Date;
  allocationPercent: unknown;
  loadProfile?: unknown;
}): number {
  const start = startOfUtcDay(assignment.assignmentStartDate);
  const end = startOfUtcDay(assignment.assignmentEndDate);
  if (end < start) return 0;

  const resolveLoadPercent = createAssignmentLoadPercentResolver(assignment);
  if (!assignment.loadProfile || (assignment.loadProfile as { mode?: string }).mode !== 'curve') {
    return resolveLoadPercent(start);
  }
  let sum = 0;
  let days = 0;
  const cursor = new Date(start);
  while (cursor <= end) {
    sum += resolveLoadPercent(cursor);
    days += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return days > 0 ? sum / days : 0;
}
export type * from "./resource-plan";

type ColumnSource = {
  assignmentStartDate: string;
  assignmentEndDate: string;
  allocationPercent: unknown;
  loadProfile?: unknown;
};
type ColumnChange =
  | { loadProfile: { mode: 'flat' }; allocationPercent: number }
  | {
      loadProfile: { mode: 'curve'; points: Array<{ date: string; value: number }> };
      assignmentStartDate?: string;
      assignmentEndDate?: string;
    };
const dayMs = 86_400_000;
const day = (date: string) => Math.floor(Date.parse(date) / dayMs) * dayMs;

export function periodValues(source: ColumnSource, start: number, end: number) {
  const resolve = createAssignmentLoadPercentResolver(source);
  const values: number[] = [];
  for (let time = start; time <= end; time += dayMs) {
    values.push(
      time < day(source.assignmentStartDate) || time > day(source.assignmentEndDate)
        ? 0
        : Number(resolve(new Date(time)).toFixed(6)),
    );
  }
  return values;
}

export function changeColumn(
  source: ColumnSource,
  { start, end }: { start: number; end: number },
  value: number,
): ColumnChange {
  const first = day(source.assignmentStartDate);
  const last = day(source.assignmentEndDate);
  const nextFirst = Math.min(first, start);
  const nextLast = Math.max(last, end);
  if (nextFirst === nextLast) return { loadProfile: { mode: 'flat' }, allocationPercent: value };

  const resolve = createAssignmentLoadPercentResolver(source);
  const values = new Map<number, number>();
  for (const point of (source.loadProfile as { points?: Array<{ date: string; value: number }> } | null)?.points ??
    []) {
    const time = day(point.date);
    if (time < start || time > end) values.set(time, point.value);
  }
  // Pin both sides of each step so interpolation cannot alter neighboring days.
  for (const time of [first, start - dayMs, end + dayMs, last]) {
    if (time >= first && time <= last && !values.has(time)) values.set(time, resolve(new Date(time)));
  }
  // Extending an assignment must not interpolate across unassigned periods.
  if (end + dayMs < first) {
    values.set(end + dayMs, 0);
    values.set(first - dayMs, 0);
  }
  if (start - dayMs > last) {
    values.set(last + dayMs, 0);
    values.set(start - dayMs, 0);
  }
  values.set(start, value);
  values.set(end, value);
  const points = [...values]
    .sort(([a], [b]) => a - b)
    .map(([time, value]) => ({
      date:
        time === first
          ? source.assignmentStartDate
          : time === last
            ? source.assignmentEndDate
            : new Date(time).toISOString(),
      value,
    }));
  return {
    loadProfile: { mode: 'curve', points },
    ...(nextFirst < first && { assignmentStartDate: new Date(nextFirst).toISOString() }),
    ...(nextLast > last && { assignmentEndDate: new Date(nextLast).toISOString() }),
  };
}
