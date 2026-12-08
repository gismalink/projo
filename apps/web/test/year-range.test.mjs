import assert from 'node:assert/strict';
import test from 'node:test';
import { yearRangeStyle } from '../src/components/timeline/year-range.ts';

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
