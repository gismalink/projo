import assert from 'node:assert/strict';
import test from 'node:test';
import { assignedRange, fitPlanDates, yearRangeStyle } from '../src/components/timeline/year-range.ts';

test('timeline clips inclusive dates to the displayed calendar year', () => {
  function verify(year, from, to, startDay, visibleDays, daysInYear) {
    const { left, width } = yearRangeStyle(year, from, to);
    assert.ok(Math.abs(parseFloat(left) * daysInYear / 100 - startDay) < 1e-8);
    assert.ok(Math.abs(parseFloat(width) * daysInYear / 100 - visibleDays) < 1e-8);
  }
  verify(2027, '2026-10-15', '2027-02-28', 0, 59, 365);
  verify(2027, '2027-01-01', '2027-12-31', 0, 365, 365);
  verify(2027, '2027-12-31', '2028-04-15', 364, 1, 365);
  verify(2028, '2028-02-29', '2028-02-29', 59, 1, 366);
  assert.equal(yearRangeStyle(2028, '2027-01-01', '2027-12-31').display, 'none');
  assert.equal(yearRangeStyle(2027, '2028-01-01', '2028-04-15').display, 'none');
});

test('fit uses actual loaded dates across years, ignoring deleted columns and empty assignments', () => {
  const empty = { assignmentStartDate: '2026-01-01', assignmentEndDate: '2029-12-31', allocationPercent: 0 };
  assert.equal(assignedRange([]), null);
  assert.equal(assignedRange([empty]), null);
  const curve = {
    ...empty,
    loadProfile: { mode: 'curve', points: [
      { date: '2026-01-01', value: 0 }, { date: '2026-12-19', value: 0 },
      { date: '2027-02-01', value: 60 }, { date: '2027-03-01', value: 0 },
      { date: '2029-12-31', value: 0 },
    ] },
  };
  assert.deepEqual(assignedRange([curve]), { startIso: '2026-12-20T00:00:00.000Z', endIso: '2027-02-28T00:00:00.000Z' });
  assert.deepEqual(assignedRange([empty, curve, {
    assignmentStartDate: '2028-03-01', assignmentEndDate: '2028-04-15', allocationPercent: '20',
  }]), { startIso: '2026-12-20T00:00:00.000Z', endIso: '2028-04-15T00:00:00.000Z' });
});

test('both or either project edge can fit the team without reversing dates or writing unchanged dates', () => {
  const plan = { startDate: '2027-03-01', endDate: '2027-09-10' };
  const fact = { startIso: '2027-02-10', endIso: '2027-07-08' };
  assert.deepEqual(fitPlanDates(plan, fact, 'both'), { start: fact.startIso, end: fact.endIso });
  assert.deepEqual(fitPlanDates(plan, fact, 'left'), { start: fact.startIso, end: plan.endDate });
  assert.deepEqual(fitPlanDates(plan, fact, 'right'), { start: plan.startDate, end: fact.endIso });
  assert.equal(fitPlanDates(plan, { ...fact, startIso: plan.startDate }, 'left'), null);
  assert.equal(fitPlanDates(plan, { ...fact, endIso: '2027-02-20' }, 'right'), null);
});
