import { clampPercent, createAssignmentLoadPercentResolver } from '@projo/shared';
import type { AssignmentItem } from '../../api/client';

const dayMs = 86_400_000;
const day = (date: string) => Math.floor(Date.parse(date) / dayMs) * dayMs;
type LoadSource = Pick<
  AssignmentItem,
  'assignmentStartDate' | 'assignmentEndDate' | 'allocationPercent' | 'loadProfile'
>;

export type LoadColumn = { start: number; end: number; value: number };

// Match the API's proportional point scaling while a date change is in flight.
export function previewColumnRange(source: AssignmentItem, start: Date, end: Date): AssignmentItem {
  const next = { ...source, assignmentStartDate: start.toISOString(), assignmentEndDate: end.toISOString() };
  const profile = source.loadProfile;
  if (profile?.mode !== 'curve' || !profile.points?.length) return next;
  const from = Date.parse(source.assignmentStartDate);
  const span = Date.parse(source.assignmentEndDate) - from;
  if (span <= 0) return next;
  const nextSpan = end.getTime() - start.getTime();
  next.loadProfile = {
    mode: 'curve',
    points: profile.points.map(point => {
      const ratio = (Date.parse(point.date) - from) / span;
      return { date: new Date(start.getTime() + ratio * nextSpan).toISOString(), value: point.value };
    }),
  };
  return next;
}

export function draggedPercent(value: number, offsetY: number, fine: boolean) {
  const step = fine ? 1 : 5;
  if (Math.abs(offsetY) < step / 2) return value;
  return clampPercent(Math.round((value + offsetY) / step) * step);
}

export function newColumnValue(columns: LoadColumn[], index: number) {
  return columns[index - 1]?.value || columns[index + 1]?.value || 100;
}

export function loadColumns(
  source: LoadSource,
  year: number,
  step: 7 | 30,
) {
  const assignedFrom = day(source.assignmentStartDate);
  const assignedTo = day(source.assignmentEndDate);
  const first = Date.UTC(year, 0, 1);
  const last = Date.UTC(year, 11, 31);
  const resolve = createAssignmentLoadPercentResolver(source);
  const columns: LoadColumn[] = [];
  for (let start = first; start <= last; ) {
    const date = new Date(start);
    const next =
      step === 30 ? Date.UTC(year, date.getUTCMonth() + 1, 1) : start + (8 - (date.getUTCDay() || 7)) * dayMs;
    const end = Math.min(last, next - dayMs);
    const from = Math.max(start, assignedFrom);
    const to = Math.min(end, assignedTo);
    if (from > to) {
      columns.push({ start, end, value: 0 });
    } else {
      let sum = 0;
      for (let time = from; time <= to; time += dayMs) sum += resolve(new Date(time));
      columns.push({ start: from, end: to, value: Number((sum / (1 + (to - from) / dayMs)).toFixed(2)) });
    }
    start = next;
  }
  return columns;
}

export { changeColumn } from '@projo/shared';
