import assert from 'node:assert/strict';
import test from 'node:test';
import { createAssignmentLoadPercentResolver } from '@projo/shared';
import {
  changeColumn,
  draggedPercent,
  loadColumns,
  newColumnValue,
  previewColumnRange,
} from '../src/components/timeline/load-columns.ts';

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
  assert.equal(weeks.filter(c => c.value).at(-1).end, Date.UTC(2028, 2, 10));
  const months = loadColumns(source, 2028, 30);
  assert.equal(months.length, 12);
  assert.equal(months.filter(c => c.value).length, 3);
  assert.equal(months[1].end, Date.UTC(2028, 1, 29));
  assert.ok(loadColumns(source, 2029, 7).every(c => c.value === 0));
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
  const column = loadColumns(one, 2028, 30)[1];
  assert.deepEqual(changeColumn(one, column, 100), { loadProfile: { mode: 'flat' }, allocationPercent: 100 });
});

test('drag snaps to 5% or 1%, preserves clicks and clamps at both ends', () => {
  assert.equal(draggedPercent(40, 12, false), 50);
  assert.equal(draggedPercent(40, 12, true), 52);
  assert.equal(draggedPercent(40, -8, false), 30);
  assert.equal(draggedPercent(40, -8, true), 32);
  assert.equal(draggedPercent(33.33, 0, false), 33.33);
  assert.equal(draggedPercent(99, 20, false), 100);
  assert.equal(draggedPercent(2, -10, true), 0);
});

test('adding a column prefers the immediate left neighbor, then right, then 100', () => {
  const columns = [0, 25, 0, 75, 0, 0].map((value) => ({ value }));
  assert.equal(newColumnValue(columns, 0), 25);
  assert.equal(newColumnValue(columns, 2), 25);
  assert.equal(newColumnValue(columns, 4), 75);
  assert.equal(newColumnValue(columns, 5), 100);
});

test('empty periods can be added across a gap and removed again without changing other days', () => {
  const one = { assignmentStartDate: '2028-03-15', assignmentEndDate: '2028-03-15', allocationPercent: 60 };
  const periods = (item) => loadColumns(item, 2028, 30);
  const columns = periods(one);
  assert.deepEqual(
    columns.slice(0, 5).map((c) => c.value),
    [0, 0, 60, 0, 0],
  );
  for (const index of [0, 4]) {
    const added = { ...one, ...changeColumn(one, columns[index], 100) };
    const resolve = createAssignmentLoadPercentResolver(added);
    assert.equal(resolve(new Date('2028-03-15')), 60);
    assert.equal(resolve(new Date(index === 0 ? '2028-03-14' : '2028-03-16')), 0);
    assert.equal(periods(added)[index].value, 100);
    const removed = { ...added, ...changeColumn(added, periods(added)[index], 0) };
    assert.equal(periods(removed)[index].value, 0);
    assert.equal(createAssignmentLoadPercentResolver(removed)(new Date('2028-03-15')), 60);
  }
});

test('date previews move curve points with the assignment and preserve their relative positions', () => {
  const item = {
    assignmentStartDate: '2027-01-01',
    assignmentEndDate: '2027-01-11',
    loadProfile: {
      mode: 'curve',
      points: [
        { date: '2027-01-01', value: 30 },
        { date: '2027-01-06', value: 70 },
        { date: '2027-01-11', value: 0 },
      ],
    },
  };
  const moved = previewColumnRange(item, new Date('2027-02-01'), new Date('2027-02-21'));
  assert.deepEqual(moved.loadProfile.points.map(p => [p.date.slice(0, 10), p.value]), [
    ['2027-02-01', 30], ['2027-02-11', 70], ['2027-02-21', 0],
  ]);
  assert.equal(item.loadProfile.points[1].date, '2027-01-06');
});

test('empty weeks and months extend an assignment to either end of the year', () => {
  const item = { assignmentStartDate: '2027-05-01', assignmentEndDate: '2027-07-31', allocationPercent: 40 };
  for (const step of [7, 30]) {
    const columns = loadColumns(item, 2027, step);
    assert.equal(columns[0].start, Date.UTC(2027, 0, 1));
    assert.equal(columns.at(-1).end, Date.UTC(2027, 11, 31));
    const earlier = { ...item, ...changeColumn(item, columns[0], 75) };
    const extended = { ...earlier, ...changeColumn(earlier, columns.at(-1), 80) };
    const resolve = createAssignmentLoadPercentResolver(extended);
    assert.deepEqual(['01-01', '04-30', '06-01', '08-01', '12-31'].map(d => resolve(new Date('2027-' + d))), [75, 0, 40, 0, 80]);
  }
});
