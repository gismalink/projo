import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultSort, groupLoad } from '../src/components/resource-plan/load-groups.ts';

const row = (name, department, total, active = true) => ({
  id: name, name, departmentId: department || null, department,
  eligible: [active, true], totals: [total, 50],
});
const people = [
  row('Яна', 'Дизайн', 9), row('Борис', 'Дизайн', 125.5), row('Анна', 'Дизайн', 125.5),
  row('Алла', 'Дизайн', 0, false), row('Глеб', 'Дизайн', 100),
  row('Лев', '', 0), row('Ева', 'Аналитика', 10),
];
const names = (groups) => groups.find(g => g.name === 'Дизайн').members.map(p => p.name);

test('departments reverse independently, unassigned people stay visible, names break ties', () => {
  const groups = groupLoad(people, defaultSort, 'Без отдела', false);
  assert.deepEqual(groups.map(g => g.name), ['Аналитика', 'Без отдела', 'Дизайн']);
  const reversed = groupLoad(people, { ...defaultSort, departmentDesc: true }, 'Без отдела', false);
  assert.deepEqual(reversed.map(g => g.name), ['Дизайн', 'Без отдела', 'Аналитика']);
  assert.deepEqual(names(reversed), names(groups));
  assert.equal(people[0].name, 'Яна');
});

test('month sorting uses numeric percentages and puts hidden or inactive cells last', () => {
  const sort = { ...defaultSort, month: 0 };
  assert.deepEqual(names(groupLoad(people, sort, 'Без отдела', false)), ['Яна', 'Глеб', 'Анна', 'Борис', 'Алла']);
  assert.deepEqual(names(groupLoad(people, { ...sort, descending: true }, 'Без отдела', true)),
    ['Анна', 'Борис', 'Яна', 'Алла', 'Глеб']);
  assert.deepEqual(names(groupLoad(people, { ...sort, month: 1 }, 'Без отдела', false)),
    ['Алла', 'Анна', 'Борис', 'Глеб', 'Яна']);
});
