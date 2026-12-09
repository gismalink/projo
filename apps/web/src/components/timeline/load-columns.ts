import { createAssignmentLoadPercentResolver } from '@projo/shared';
import type { AssignmentItem, AssignmentLoadChange } from '../../api/client';

const dayMs = 86_400_000;
const day = (date: string) => Math.floor(Date.parse(date) / dayMs) * dayMs;
type LoadSource = Pick<
  AssignmentItem,
  'assignmentStartDate' | 'assignmentEndDate' | 'allocationPercent' | 'loadProfile'
>;

export type LoadColumn = { start: number; end: number; value: number };

export function loadColumns(source: LoadSource, year: number, step: 7 | 30) {
  const first = Math.max(day(source.assignmentStartDate), Date.UTC(year, 0, 1));
  const last = Math.min(day(source.assignmentEndDate), Date.UTC(year, 11, 31));
  const resolve = createAssignmentLoadPercentResolver(source);
  const columns: LoadColumn[] = [];
  for (let start = first; start <= last; ) {
    const date = new Date(start);
    const next =
      step === 30 ? Date.UTC(year, date.getUTCMonth() + 1, 1) : start + (8 - (date.getUTCDay() || 7)) * dayMs;
    const end = Math.min(last, next - dayMs);
    let sum = 0;
    for (let time = start; time <= end; time += dayMs) sum += resolve(new Date(time));
    columns.push({ start, end, value: Number((sum / (1 + (end - start) / dayMs)).toFixed(2)) });
    start = next;
  }
  return columns;
}

export function changeColumn(
  source: LoadSource,
  { start, end }: LoadColumn,
  value: number,
): AssignmentLoadChange {
  const first = day(source.assignmentStartDate);
  const last = day(source.assignmentEndDate);
  if (first === last) return { loadProfile: { mode: 'flat' }, allocationPercent: value };

  const resolve = createAssignmentLoadPercentResolver(source);
  const values = new Map<number, number>();
  for (const point of source.loadProfile?.points ?? []) {
    const time = day(point.date);
    if (time < start || time > end) values.set(time, point.value);
  }
  // Pin both sides of each step so interpolation cannot alter neighboring days.
  for (const time of [first, start - dayMs, end + dayMs, last]) {
    if (time >= first && time <= last && !values.has(time)) values.set(time, resolve(new Date(time)));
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
  return { loadProfile: { mode: 'curve', points } };
}
