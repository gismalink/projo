import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateTimelineLoad } from '../src/components/timeline/project-load.ts';

const assignment = {
  projectId: 'A', employeeId: '1', assignmentStartDate: '2027-12-01',
  assignmentEndDate: '2028-01-03', allocationPercent: 50,
};

test('project shares use all assignments even when the overview is filtered', () => {
  const result = aggregateTimelineLoad([
    assignment,
    { ...assignment, employeeId: '2', projectId: 'B', allocationPercent: 100 },
    { ...assignment, employeeId: '3', projectId: 'B' },
  ], 2028, [true, false, true], new Set(['1']));
  result.addPeriod(0, 3);
  assert.deepEqual(result.rawTotals, [50, 0, 50]);
  assert.equal(result.projectShares.get('A')[0].percent, 25);
  assert.equal(result.projectShares.get('B')[0].percent, 75);
  assert.equal(result.emptyShares[0].percent, 0);
});

test('share is a ratio of period totals, with curves, partial periods and days without load', () => {
  const result = aggregateTimelineLoad([
    { ...assignment, assignmentStartDate: '2028-01-01', loadProfile: { mode: 'curve', points: [
      { date: '2028-01-01', value: 0 }, { date: '2028-01-03', value: 100 },
    ] } },
    { ...assignment, projectId: 'B' },
  ], 2028, [true, true, false, true], null);
  result.addPeriod(0, 2);
  result.addPeriod(2, 4);
  assert.deepEqual(result.rawTotals, [50, 100, 0, 0]);
  const [first, second] = result.projectShares.get('A');
  assert.equal(first.percent, 100 * 50 / 150);
  assert.equal(first.width, '50%');
  assert.equal(second.percent, null);
  assert.equal(result.emptyShares[1].percent, null);
});

test('leap day and assignments across the year boundary stay on the annual scale', () => {
  const result = aggregateTimelineLoad([
    { ...assignment, assignmentStartDate: '2028-02-29', assignmentEndDate: '2029-01-01' },
  ], 2028, Array(366).fill(true), null);
  result.addPeriod(31, 60);
  result.addPeriod(365, 366);
  const [february, last] = result.projectShares.get('A');
  assert.equal(february.end, Date.UTC(2028, 1, 29));
  assert.equal(february.percent, 100);
  assert.equal(last.end, Date.UTC(2028, 11, 31));
  assert.equal(last.percent, 100);
});
