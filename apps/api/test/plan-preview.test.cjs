const assert = require('node:assert/strict');
const test = require('node:test');
require('ts-node').register({ project: require.resolve('../tsconfig.json'), transpileOnly: true });
const { buildPlanPreview, selectPreviewYear } = require('../src/users/plan-preview');

function project(year, load) {
  const startDate = new Date(Date.UTC(year, 0, 1));
  const endDate = new Date(Date.UTC(year, 11, 31));
  return { startDate, endDate, assignments: load === undefined ? [] : [{
    employeeId: String(year), allocationPercent: load, assignmentStartDate: startDate, assignmentEndDate: endDate,
  }] };
}

test('preview follows dated assignments across current, future and historical plans', () => {
  const projects = [project(2025, 50), project(2026), project(2027, 80)];
  assert.equal(selectPreviewYear(projects, 2026), 2027);
  assert.equal(selectPreviewYear(projects, 2025), 2025);
  assert.equal(selectPreviewYear(projects, 2030), 2027);
  const preview = buildPlanPreview(projects, 2027, 0, new Map());
  assert.equal(preview.hasAssignments, true);
  assert.equal(preview.projectsCount, 3);
  assert.equal(preview.totalAllocationPercent, 80);
  assert.equal(preview.peakAllocationPercent, 80);
  assert.deepEqual(preview.monthlyLoadStats.map(m => m.avgAllocationPercent), Array(12).fill(80));
});

test('project-only and empty plans have an explicit empty preview', () => {
  assert.equal(selectPreviewYear([project(2028)], 2026), 2028);
  assert.equal(selectPreviewYear([], 2026), 2026);
  const preview = buildPlanPreview([project(2028)], 2028, 15, new Map());
  assert.equal(preview.hasAssignments, false);
  assert.equal(preview.monthlyLoadStats.length, 12);
});

test('preview respects working day overrides and employee capacity', () => {
  const p = project(2027, 100);
  const saturday = new Date('2027-01-02T00:00:00Z');
  p.assignments[0].assignmentStartDate = p.assignments[0].assignmentEndDate = saturday;
  assert.equal(buildPlanPreview([p], 2027, 2, new Map()).peakAllocationPercent, 0);
  const preview = buildPlanPreview([p], 2027, 2, new Map([[saturday.getTime(), true]]));
  assert.equal(preview.peakAllocationPercent, 50);
  assert.ok(preview.monthlyLoadStats[0].avgAllocationPercent > 0);
  assert.equal(preview.monthlyLoadStats[1].avgAllocationPercent, 0);
});
