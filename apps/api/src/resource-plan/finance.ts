import type { ResourceSalary } from '@projo/shared';
import { round } from './monthly';

export const sumCosts = (values: (number | null)[]) =>
  values.includes(null) ? null : round(values.reduce<number>((s, n) => s + (n ?? 0), 0));
export function monthlyRubles(rates: ResourceSalary[], date: string) {
  const rate = rates.find((r) => r.from <= date && (!r.to || r.to >= date));
  return rate?.currency === 'RUB' ? rate.amount : null;
}
