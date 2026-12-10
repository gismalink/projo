import type { CostRate } from '@prisma/client';
import { startOfUtcDay } from '../common/load-profile.utils';

export const DAY_MS = 86_400_000;

type CostDay = {
  date: Date;
  working: boolean;
  onVacation: boolean;
  currency?: string;
  monthlyDailyRate?: number;
  hourlyRate?: number;
};

type Vacation = { employeeId: string; startDate: Date; endDate: Date };
type CalendarDay = { date: Date; isWorkingDay: boolean };

export function createCostCalendar(rates: CostRate[], vacations: Vacation[], calendar: CalendarDay[]) {
  const personal = new Map<string, CostRate[]>();
  const roles = new Map<string, CostRate[]>();
  for (const rate of rates) {
    for (const [id, index] of [[rate.employeeId, personal], [rate.roleId, roles]] as const) {
      if (!id) continue;
      const history = index.get(id);
      if (history) history.push(rate);
      else index.set(id, [rate]);
    }
  }

  const leaves = new Map<string, Array<{ start: number; end: number }>>();
  for (const entry of vacations) {
    const interval = { start: startOfUtcDay(entry.startDate).getTime(), end: startOfUtcDay(entry.endDate).getTime() };
    const employeeLeaves = leaves.get(entry.employeeId);
    if (employeeLeaves) employeeLeaves.push(interval);
    else leaves.set(entry.employeeId, [interval]);
  }
  const working = new Map(calendar.map(day => [day.date.getTime(), day.isWorkingDay]));
  const byEmployee = new Map<string, Map<number, CostDay>>();

  // Projects in a batch share the same employee, rate history and leave calendar.
  return (employeeId: string, roleId: string) => {
    const days = byEmployee.get(employeeId) ?? new Map<number, CostDay>();
    byEmployee.set(employeeId, days);
    const employeeRates = personal.get(employeeId) ?? [];
    const roleRates = roles.get(roleId) ?? [];
    const vacations = leaves.get(employeeId) ?? [];
    return (time: number): CostDay => {
      const known = days.get(time);
      if (known) return known;
      const date = new Date(time);
      const effective = (rate: CostRate) => rate.validFrom <= date && (!rate.validTo || rate.validTo >= date);
      const rate = employeeRates.find(effective) ?? roleRates.find(effective);
      const day: CostDay = {
        date, working: working.get(time) ?? (date.getUTCDay() !== 0 && date.getUTCDay() !== 6),
        onVacation: vacations.some(interval => interval.start <= time && time <= interval.end),
        currency: rate?.currency,
      };
      if (rate?.amountPerMonth != null) {
        const monthLength = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
        day.monthlyDailyRate = Number(rate.amountPerMonth) / monthLength;
      } else if (rate) {
        day.hourlyRate = Number(rate.amountPerHour);
      }
      days.set(time, day);
      return day;
    };
  };
}
