import assert from 'node:assert/strict';
import test from 'node:test';
import { createAssignmentLoadPercentResolver } from '@projo/shared';
import { changeColumn, loadColumns } from '../src/components/timeline/load-columns.ts';

const source = {
  assignmentStartDate: '2027-12-29',
  assignmentEndDate: '2028-03-10',
  allocationPercent: 50,
  loadProfile: {
    mode: 'curve',
    points: [
      { date: '2027-12-29', value: 10 },
      { date: '2028-02-14', value: 80 },
      { date: '2028-03-10', value: 25 },
    ],
  },
};

test('columns clip calendar weeks and leap months to the visible assignment', () => {
  const weeks = loadColumns(source, 2028, 7);
  assert.equal(weeks[0].start, Date.UTC(2028, 0, 1));
  assert.equal(weeks[0].end, Date.UTC(2028, 0, 2));
  assert.equal(weeks[1].start, Date.UTC(2028, 0, 3));
  assert.equal(weeks.at(-1).end, Date.UTC(2028, 2, 10));
  const months = loadColumns(source, 2028, 30);
  assert.equal(months.length, 3);
  assert.equal(months[1].end, Date.UTC(2028, 1, 29));
  assert.equal(loadColumns(source, 2029, 7).length, 0);
});

test('column edits preserve all neighboring daily values, including the other year', () => {
  const original = createAssignmentLoadPercentResolver(source);
  for (const step of [7, 30]) {
    for (const column of loadColumns(source, 2028, step)) {
      const updated = changeColumn(source, column, 75);
      const points = updated.loadProfile.points;
      assert.ok(points.every((p, i) => !i || Date.parse(points[i - 1].date) < Date.parse(p.date)));
      const resolve = createAssignmentLoadPercentResolver({ ...source, ...updated });
      for (
        let time = Date.parse(source.assignmentStartDate);
        time <= Date.parse(source.assignmentEndDate);
        time += 86400000
      ) {
        const date = new Date(time);
        const expected = time >= column.start && time <= column.end ? 75 : original(date);
        assert.ok(Math.abs(resolve(date) - expected) < 1e-8);
      }
    }
  }
});

test('single-day assignments use a flat percentage without duplicate timestamps', () => {
  const one = { assignmentStartDate: '2028-02-29', assignmentEndDate: '2028-02-29', allocationPercent: 0 };
  const [column] = loadColumns(one, 2028, 30);
  assert.deepEqual(changeColumn(one, column, 100), { loadProfile: { mode: 'flat' }, allocationPercent: 100 });
});
