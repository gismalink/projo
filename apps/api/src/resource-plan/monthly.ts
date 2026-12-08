import { BadRequestException } from '@nestjs/common';
import type { ProjectAssignment } from '@prisma/client';
import { createAssignmentLoadPercentResolver, getAverageAssignmentLoadPercent } from '@projo/shared';

export const DAY = 86400000;
export const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const monthStart = (year: number, index: number) => Date.UTC(year, index, 1);
export type Employment = { status: string; hiredOn: Date | null; leftOn: Date | null };
export function employed(e: Employment, day: number) {
  return (
    (e.status === 'active' || !!e.leftOn) &&
    (!e.hiredOn || +e.hiredOn <= day) &&
    (!e.leftOn || +e.leftOn >= day)
  );
}
export function checkYear(year: number) {
  if (!Number.isInteger(year) || year < 1900 || year > 2200)
    throw new BadRequestException('Укажите год от 1900 до 2200');
}
export function checkMonth(month: number) {
  if (!Number.isInteger(month) || month < 1 || month > 12)
    throw new BadRequestException('Некорректный месяц');
}
export function checkPercent(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 100 || value !== round(value))
    throw new BadRequestException('Доля должна быть от 0 до 100 с точностью до сотых');
}
type Assignment = Pick<
  ProjectAssignment,
  'assignmentStartDate' | 'assignmentEndDate' | 'allocationPercent' | 'loadProfile'
>;
const midnight = (day: Date) => Math.floor(+day / DAY) * DAY;
export function dailyLoad(a: Assignment | null) {
  if (!a) return (_: Date) => 0;
  const resolve = createAssignmentLoadPercentResolver(a);
  const start = midnight(a.assignmentStartDate),
    end = midnight(a.assignmentEndDate);
  return (d: Date) => (+d >= start && +d <= end ? resolve(d) : 0);
}

// Retain the original curve outside edited intervals, including both sides of each discontinuity.
export function patchMonths(
  a: Assignment | null,
  e: Employment,
  year: number,
  edits: Map<number, number>,
  daily: Record<string, number[]> = {},
  preserveRow = false,
) {
  const ranges = [...edits]
    .map(([month, value]) => {
      checkMonth(month);
      checkPercent(value);
      const start = Math.max(monthStart(year, month - 1), e.hiredOn?.getTime() ?? -Infinity);
      const end = Math.min(monthStart(year, month) - DAY, e.leftOn?.getTime() ?? Infinity);
      if (start > end || !employed(e, start)) {
        if (value) throw new BadRequestException('Сотрудник не работает в выбранном месяце');
        return null;
      }
      const values = daily[month];
      if (values && values.length !== (end - start) / DAY + 1)
        throw new BadRequestException('Дневной профиль не соответствует датам работы');
      return { start, end, value, values };
    })
    .filter((r) => r !== null);
  const nonzero = ranges.filter((r) => r.value > 0 || r.values?.some((v) => v > 0));
  if (!a && !nonzero.length && preserveRow) {
    const first = ranges[0]?.start ?? monthStart(year, 0),
      last = ranges[ranges.length - 1]?.end ?? monthStart(year, 12) - DAY;
    return {
      assignmentStartDate: new Date(first),
      assignmentEndDate: new Date(last),
      allocationPercent: 0,
      loadProfile: { mode: 'flat' },
    };
  }
  if (!ranges.length || (!a && !nonzero.length)) return null;
  const start = Math.min(a ? midnight(a.assignmentStartDate) : Infinity, ...nonzero.map((r) => r.start));
  const end = Math.max(a ? midnight(a.assignmentEndDate) : -Infinity, ...nonzero.map((r) => r.end));
  const times = new Set([start, end]);
  const original = a?.loadProfile as { points?: { date: string }[] } | null;
  if (a) {
    for (const t of [midnight(a.assignmentStartDate), midnight(a.assignmentEndDate)]) {
      times.add(t);
      times.add(t - DAY);
      times.add(t + DAY);
    }
    for (const p of original?.points ?? []) times.add(midnight(new Date(p.date)));
  }
  for (const r of ranges) for (const t of [r.start - DAY, r.start, r.end, r.end + DAY]) times.add(t);
  for (const r of ranges) if (r.values) r.values.forEach((_, i) => times.add(r.start + i * DAY));
  const load = dailyLoad(a);
  const points = [...times]
    .filter((t) => t >= start && t <= end)
    .sort((a, b) => a - b)
    .map((t) => {
      const range = ranges.find((r) => t >= r.start && t <= r.end);
      return {
        date: new Date(t).toISOString(),
        value: range ? (range.values?.[(t - range.start) / DAY] ?? range.value) : load(new Date(t)),
      };
    });
  const flat = points.every((p) => p.value === points[0].value);
  const loadProfile = flat ? { mode: 'flat' } : { mode: 'curve', points };
  const assignmentStartDate = new Date(start),
    assignmentEndDate = new Date(end);
  const allocationPercent = round(
    getAverageAssignmentLoadPercent({
      assignmentStartDate,
      assignmentEndDate,
      allocationPercent: points[0].value,
      loadProfile,
    }),
  );
  return { assignmentStartDate, assignmentEndDate, allocationPercent, loadProfile };
}
