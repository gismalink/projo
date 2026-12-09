import assert from 'node:assert/strict';
import test from 'node:test';
import { withDepartmentColors } from '../src/hooks/department-colors.ts';

test('departments keep distinct colors when uncolored, duplicated or reordered', () => {
  const departments = [
    { id: 'a', colorHex: '#2458a6' },
    { id: 'b', colorHex: '#2458A6' },
    ...Array.from({ length: 20 }, (_, i) => ({ id: 'team-' + i })),
  ];
  const colored = withDepartmentColors(departments);
  assert.equal(colored[0].colorHex, '#2458A6');
  assert.equal(new Set(colored.map(d => d.colorHex)).size, departments.length);
  assert.deepEqual(withDepartmentColors([...departments].reverse()).reverse(), colored);
  assert.ok(colored.every(d => /^#[0-9A-F]{6}$/.test(d.colorHex)));
});
