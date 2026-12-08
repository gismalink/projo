import type { ResourcePerson, ResourcePlan, ResourceTransfer } from '@projo/shared';
import { DEFAULT_GRADES, LEGACY_GRADE_RENAMES } from '../grades/grade-catalog';
import { monthlyRubles, sumCosts } from './finance';
import { checkMonth, DAY, iso, monthStart, round } from './monthly';

const levels = DEFAULT_GRADES.map((grade) => grade.name);
const aliases = new Map(LEGACY_GRADE_RENAMES.map((grade) => [grade.from, grade.to]));
function canonicalGrade(value: string) {
  const key = value.trim().toLowerCase();
  return aliases.get(key) ?? key;
}
function gradeDistance(a: string, b: string) {
  const first = canonicalGrade(a),
    second = canonicalGrade(b);
  if (first && first === second) return 0;
  const x = levels.indexOf(first),
    y = levels.indexOf(second);
  return x < 0 || y < 0 ? Number.POSITIVE_INFINITY : Math.abs(x - y);
}
function replacementCost(e: ResourcePerson, year: number, m: number, percent: number) {
  const start = monthStart(year, m),
    end = monthStart(year, m + 1),
    count = (end - start) / DAY;
  let amount = 0;
  for (let day = start; day < end; day += DAY) {
    const d = iso(new Date(day));
    if ((e.hiredOn && d < e.hiredOn) || (e.leftOn && d > e.leftOn) || percent === 0) continue;
    const rate = monthlyRubles(e.salaries ?? [], d);
    if (rate === null) return null;
    amount += (rate * percent) / (count * 100);
  }
  return round(amount);
}
export function suggestions(
  plan: ResourcePlan,
  month: number,
  request?: Pick<ResourceTransfer, 'from' | 'to' | 'projectId' | 'amount'>,
): ResourceTransfer[] {
  checkMonth(month);
  const i = month - 1;
  const offers: ResourceTransfer[] = [];
  for (const p of plan.projects)
    for (const row of p.rows) {
      const from = plan.employees.find((e) => e.id === row.employeeId)!;
      const over = from.totals[i] > 100;
      const cost = p.costs ? sumCosts(p.costs) : null;
      const overBudget = plan.financial && p.limit != null && cost !== null && cost > p.limit;
      if (!from.departmentId || !row.months[i] || (!over && !overBudget)) continue;
      const candidates: ResourceTransfer[] = [];
      const available = plan.employees.filter(
        (e) => e.id !== from.id && e.departmentId === from.departmentId && e.eligible[i] && e.totals[i] < 100,
      );
      for (const to of available) {
        const rank = gradeDistance(from.grade, to.grade);
        const target = p.rows.find((r) => r.employeeId === to.id);
        const max = round(Math.min(row.months[i], over ? from.totals[i] - 100 : 100, 100 - to.totals[i]));
        const custom =
          request && request.projectId === p.id && request.from === from.id && request.to === to.id;
        const amount = custom ? request.amount : max;
        if (amount <= 0 || amount > max) continue;
        const targetCell = target?.months[i] ?? 0;
        let budgetDelta: number | null = null;
        if (plan.financial) {
          const a = replacementCost(from, plan.year, i, round(row.months[i] - amount)),
            b = replacementCost(to, plan.year, i, round(targetCell + amount));
          const oldA = row.costs![i],
            oldB = target ? target.costs![i] : 0;
          if (a !== null && b !== null && oldA !== null && oldB !== null)
            budgetDelta = round(a + b - oldA - oldB);
        }
        if (!over && (budgetDelta === null || budgetDelta >= 0)) continue;
        candidates.push({
          reason: over ? 'load' : 'budget',
          projectId: p.id,
          from: from.id,
          to: to.id,
          month,
          amount,
          exact: rank === 0,
          sourceLoad: from.totals[i],
          targetLoad: to.totals[i],
          sourceCell: row.months[i],
          targetCell,
          ...(plan.financial ? { budgetDelta } : {}),
        });
      }
      const best = Math.min(
        ...candidates.map((s) => gradeDistance(from.grade, plan.employees.find((e) => e.id === s.to)!.grade)),
      );
      offers.push(
        ...candidates.filter(
          (s) => gradeDistance(from.grade, plan.employees.find((e) => e.id === s.to)!.grade) === best,
        ),
      );
    }
  return offers.sort(
    (a, b) =>
      Number(b.exact) - Number(a.exact) ||
      (a.budgetDelta ?? Infinity) - (b.budgetDelta ?? Infinity) ||
      b.amount - a.amount,
  );
}
