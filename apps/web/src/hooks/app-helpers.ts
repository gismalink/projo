import { ApiError } from '../api/client';
import { DEFAULT_FALLBACK_COLOR_HEX, MS_PER_DAY } from '../constants/app.constants';

const parsedStandardDayHours = Number(import.meta.env.VITE_STANDARD_DAY_HOURS ?? 8);
export const STANDARD_DAY_HOURS = Number.isFinite(parsedStandardDayHours) && parsedStandardDayHours > 0
  ? parsedStandardDayHours
  : 8;

export { createAssignmentLoadPercentResolver } from '@projo/shared';

export function daysInYear(year: number) {
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year + 1, 0, 1));
  return Math.floor((end.getTime() - start.getTime()) / MS_PER_DAY);
}

export function overlapDaysInYear(start: Date, end: Date, year: number) {
  const rangeStart = new Date(Date.UTC(year, 0, 1));
  const rangeEnd = new Date(Date.UTC(year, 11, 31));
  const effectiveStart = start > rangeStart ? start : rangeStart;
  const effectiveEnd = end < rangeEnd ? end : rangeEnd;
  if (effectiveEnd < effectiveStart) return 0;
  const ms = effectiveEnd.getTime() - effectiveStart.getTime();
  return Math.floor(ms / MS_PER_DAY) + 1;
}

export function isoToInputDate(value: string) {
  return new Date(value).toISOString().slice(0, 10);
}

export function roleColorOrDefault(colorHex?: string | null) {
  return colorHex && /^#[0-9A-Fa-f]{6}$/.test(colorHex) ? colorHex : DEFAULT_FALLBACK_COLOR_HEX;
}

export function utilizationColor(value: number) {
  if (value > 100) return '#D64545';
  if (value === 100) return '#2EA44F';
  return '#D9A441';
}

export function resolveErrorMessage(error: unknown, fallback: string, errorText: Record<string, string>) {
  if (error instanceof ApiError) {
    return errorText[error.code] ?? error.message ?? fallback;
  }
  if (error instanceof Error) {
    return errorText[error.message] ?? error.message ?? fallback;
  }
  return fallback;
}
