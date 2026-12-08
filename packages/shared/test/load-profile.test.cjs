const test = require('node:test');
const assert = require('node:assert/strict');
const { getAverageAssignmentLoadPercent } = require('..');
test('calendar day averages include both ends, including a one-day assignment', () => {
  const dates = [1, 2, 3].map(day => new Date(Date.UTC(2026, 0, day)));
  const assignment = {
    assignmentStartDate: dates[0], assignmentEndDate: dates[2], allocationPercent: 50,
    loadProfile: { mode: 'curve', points: dates.map((date, i) => ({ date: date.toISOString(), value: i === 1 ? 100 : 0 })) },
  };
  assert.equal(getAverageAssignmentLoadPercent(assignment), 100 / 3);
  assert.equal(getAverageAssignmentLoadPercent({ ...assignment, assignmentEndDate: dates[0], loadProfile: null }), 50);
});
