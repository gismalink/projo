const assert = require('node:assert/strict');
const test = require('node:test');
require('ts-node').register({ project: require.resolve('../tsconfig.json'), transpileOnly: true });
require('reflect-metadata');
const { CalendarService } = require('../src/calendar/calendar.service');
const { EmployeesService } = require('../src/employees/employees.service');

test('invalid upstream calendar cannot replace a complete saved year', async t => {
  for (const payload of [{ year: 2026 }, { year: 2025, holidays: [] }, { year: 2026, holidays: [] },
    { year: 2026, status: 500, holidays: [{ name: 'Ignored', date: '2026-01-01' }] },
    { year: 2026, holidays: [{ name: 'bad day', date: '2026-02-31' }] }]) {
    const fetchMock = t.mock.method(global, 'fetch', async () => Response.json(payload));
    let failures = 0;
    const db = {
      calendarDay: { count: async () => 365, deleteMany: () => assert.fail('Deleted a valid snapshot') },
      calendarYearSync: {
        findUnique: async () => ({ lastSuccessAt: new Date('2026-01-01') }),
        upsert: async ({ update }) => { assert.equal(update.lastStatus, 'error'); failures++; },
      },
    };
    assert.equal((await new CalendarService(db).syncYear(2026, true)).usedFallback, true);
    assert.equal(failures, 1);
    fetchMock.mock.restore();
  }
});

test('CSV update preserves omitted fields on an existing employee', async () => {
  let update;
  const db = {
    workspace: { findUnique: async () => ({ companyId: 'company' }) },
    role: { findMany: async () => [{ id: 'r', name: 'Design' }] },
    department: { findMany: async () => [] },
    employee: { findFirst: async () => ({ id: 'e' }), update: async args => { update = args.data; } },
  };
  const result = await new EmployeesService(db).importCsv('plan', 'name,email,role\nChanged,user@example.org,Design');
  assert.equal(result.updated, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(update)), { fullName: 'Changed', roleId: 'r' });
});
