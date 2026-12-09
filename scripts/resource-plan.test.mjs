import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'devextreme-exceljs-fork';

const base = process.env.E2E_API_URL;
const months = [
  'январь',
  'февраль',
  'март',
  'апрель',
  'май',
  'июнь',
  'июль',
  'август',
  'сентябрь',
  'октябрь',
  'ноябрь',
  'декабрь',
];
async function http(token, path, method = 'GET', body, status = method === 'POST' ? 201 : 200) {
  const form = body instanceof FormData;
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(!form ? { 'Content-Type': 'application/json' } : {}),
    },
    body: form ? body : JSON.stringify(body),
  });
  if (r.status !== status)
    assert.fail(method + ' ' + path + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return path.endsWith('/export') ? Buffer.from(await r.arrayBuffer()) : r.json();
}
async function account() {
  const id = crypto.randomUUID();
  return http(null, '/auth/register', 'POST', {
    fullName: 'Resource Test',
    email: id + '@example.org',
    password: 'Test-' + id,
  });
}
async function workbook() {
  const w = new ExcelJS.Workbook(),
    a = w.addWorksheet('Задействования'),
    c = w.addWorksheet('Контроль сумм трудозатрат'),
    p = w.addWorksheet('Сотрудники-оклады');
  a.addRow(['Проект', 'Приоритет', 'Сотрудник', 'Отдел', ...months]);
  c.addRow(['Сотрудник', ...months, 'Отдел']);
  p.addRow(['Сотрудник', 'Квалификация', 'Зарплата, р']);
  for (const [project, who, value] of [
    ['А', 'Иван', 70],
    ['Б', 'Иван', 50],
    ['Б', 'Анна', 80],
  ])
    a.addRow([project, 1, who, 'ИТ', ...Array(12).fill(value)]);
  for (const [name, value, salary, grade] of [
    ['Иван', 120, 100000, 'middle'],
    ['Анна', 80, 80000, 'middle'],
    ['Ольга', 0, 60000, 'junior'],
  ]) {
    c.addRow([name, ...Array(12).fill(value), 'ИТ']);
    p.addRow([name, grade, salary]);
  }
  return w;
}
async function upload(token, path, bytes, digest, status = 201) {
  const data = new FormData();
  data.set('file', new Blob([bytes]), 'plan.xlsx');
  if (digest) data.set('digest', digest);
  return http(token, path, 'POST', data, status);
}
async function apply(token, path, bytes) {
  const preview = await upload(token, path + '/preview', bytes);
  return upload(token, path + '/import', bytes, preview.digest);
}
test('annual resource plan through HTTP and XLSX', async () => {
  assert.ok(base, 'Set E2E_API_URL to the test API');
  const owner = await account(),
    session = await http(owner.accessToken, '/auth/projects', 'POST', { name: 'Acceptance' });
  const t = session.accessToken,
    id = session.user.workspaceId,
    path = '/resource-plan/2026';
  const w = await workbook(),
    bytes = await w.xlsx.writeBuffer();
  const preview = await upload(t, path + '/preview', bytes);
  assert.deepEqual(preview.counts, { projects: 2, employees: 3, assignments: 3 });
  assert.equal((await http(t, path)).projects.length, 0);
  await apply(t, path, bytes);
  await upload(t, path + '/import', bytes, preview.digest, 409);
  await apply(t, path, bytes);
  let plan = await http(t, path);
  const a = plan.projects.find((p) => p.name === 'А'),
    b = plan.projects.find((p) => p.name === 'Б');
  const ivan = plan.employees.find((e) => e.name === 'Иван'),
    anna = plan.employees.find((e) => e.name === 'Анна'),
    olga = plan.employees.find((e) => e.name === 'Ольга');
  assert.ok(ivan.departmentId && ivan.roleId);
  assert.equal(ivan.department, 'ИТ');
  assert.equal(ivan.role, 'Imported');
  assert.equal(ivan.totals[0], 120);
  assert.equal(anna.totals[0], 80);
  assert.equal(olga.totals[0], 0);
  assert.deepEqual(a.costs, Array(12).fill(70000));
  const proposals = await http(t, path + '/proposals/1'),
    s = proposals.find((s) => s.projectId === a.id && s.to === anna.id);
  assert.ok(proposals.every((p) => p.to !== olga.id));
  assert.ok(s.exact);
  assert.equal(s.amount, 20);
  assert.equal(s.budgetDelta, -4000);
  const quote = await http(t, path + '/quote', 'POST', { ...s, amount: 10 });
  assert.equal(quote.budgetDelta, -2000);
  await http(t, path + '/transfer', 'POST', { ...quote, budgetDelta: 0 }, 409);
  const manual = await http(t, path + '/transfer', 'POST', quote);
  assert.equal((await http(t, path)).employees.find((e) => e.id === ivan.id).totals[0], 110);
  await http(t, path + '/undo/' + manual.id, 'POST', {});
  const applied = await http(t, path + '/transfer', 'POST', s);
  plan = await http(t, path);
  assert.deepEqual(
    plan.employees.filter((e) => e.id === ivan.id || e.id === anna.id).map((e) => e.totals[0]),
    [100, 100],
  );
  assert.equal(plan.projects.find((p) => p.id === a.id).costs[0], 66000);
  assert.equal(plan.employees.find((e) => e.id === ivan.id).totals[1], 120);
  await http(t, path + '/undo/' + applied.id, 'POST', {});
  assert.deepEqual((await http(t, path)).projects.find((p) => p.id === a.id).rows, a.rows);
  await http(t, path + '/settings', 'PATCH', { projectId: a.id, limit: 100000 });
  const donorCell = { projectId: b.id, employeeId: ivan.id, month: 1 };
  await http(t, path + '/cell', 'PATCH', { ...donorCell, expected: 50, percent: 33 });
  assert.equal((await http(t, path)).employees.find((e) => e.id === ivan.id).totals[0], 103);
  await http(t, path + '/cell', 'PATCH', { ...donorCell, expected: 33, percent: 30 });
  const budgetOffers = await http(t, path + '/proposals/1');
  assert.ok(budgetOffers.some((o) => o.projectId === a.id && o.reason === 'budget' && o.budgetDelta < 0));
  await http(t, path + '/cell', 'PATCH', { ...donorCell, expected: 30, percent: 50 });
  await http(t, '/cost-rates', 'POST', {
    employeeId: ivan.id,
    amountPerMonth: 120000,
    amountPerHour: 1,
    currency: 'RUB',
    validFrom: '2026-02-01',
  });
  plan = await http(t, path);
  assert.equal(plan.projects.find((p) => p.id === a.id).limit, 100000);
  assert.deepEqual(plan.projects.find((p) => p.id === a.id).costs.slice(0, 2), [70000, 84000]);
  const cell = { projectId: b.id, employeeId: anna.id, month: 1, expected: 80, percent: 95 };
  await http(t, path + '/cell', 'PATCH', cell);
  await http(t, path + '/cell', 'PATCH', cell, 409);
  assert.equal((await http(t, path)).employees.find((e) => e.id === anna.id).totals[0], 95);
  await http(t, '/resource-plan/employee/' + anna.id + '/dates', 'PATCH', {
    hiredOn: '2026-02-15',
    leftOn: '2026-03-10',
  });
  plan = await http(t, path);
  const emp = plan.employees.find((e) => e.id === anna.id);
  assert.deepEqual(emp.eligible.slice(0, 4), [false, true, true, false]);
  assert.equal(
    plan.projects.find((p) => p.id === b.id).rows.find((r) => r.employeeId === anna.id).costs[1],
    32000,
  );
  const guest = await account();
  await http(t, '/auth/projects/' + id + '/invite', 'POST', {
    email: guest.user.email,
    permission: 'viewer',
  });
  const g = (await http(guest.accessToken, '/auth/projects/switch', 'POST', { projectId: id })).accessToken;
  const hidden = await http(g, path);
  assert.equal(hidden.financial, false);
  assert.ok(
    hidden.projects.every((p) => !('costs' in p) && !('limit' in p) && p.rows.every((r) => !('costs' in r))),
  );
  assert.ok(hidden.employees.every((e) => !('salaries' in e)));
  const safe = new ExcelJS.Workbook();
  await safe.xlsx.load(await http(g, path + '/export'));
  assert.equal(safe.worksheets.length, 2);
  assert.equal(safe.worksheets[0].columnCount, 16);
  await http(g, path + '/cell', 'PATCH', cell, 403);
  await http(t, path + '/settings', 'PATCH', { viewerFinancials: true });
  assert.equal((await http(g, path)).financial, true);
  await http(t, '/auth/projects/' + id + '/members/' + guest.user.id, 'PATCH', { permission: 'editor' });
  assert.equal((await http(g, path)).financial, false);
  await http(g, path + '/settings', 'PATCH', { viewerFinancials: true }, 403);
  await http(g, '/demo/seed', 'POST', {}, 403);
  await http(
    g,
    '/auth/projects/' + id + '/invite',
    'POST',
    { email: owner.user.email, permission: 'viewer' },
    401,
  );
  const editorOffers = await http(g, path + '/proposals/1');
  assert.ok(editorOffers.length && editorOffers.every((o) => !('budgetDelta' in o)));
  const editorChange = await http(g, path + '/transfer', 'POST', editorOffers[0]);
  await http(g, path + '/undo/' + editorChange.id, 'POST', {});
  const approx = await http(t, path + '/proposals/1');
  assert.ok(approx.some((p) => p.projectId === a.id && p.to === olga.id && !p.exact));
  await http(t, '/resource-plan/employee/' + olga.id + '/dates', 'PATCH', {
    hiredOn: '2026-02-01',
    leftOn: null,
  });
  assert.deepEqual(await http(t, path + '/proposals/1'), []);
  const assignment = (await http(t, '/assignments')).find(
    (v) => v.employeeId === ivan.id && v.projectId === a.id,
  );
  await http(t, '/assignments/' + assignment.id + '?version=' + assignment.version, 'PATCH', {
    loadProfile: {
      mode: 'curve',
      points: [
        { date: '2026-01-01', value: 0 },
        { date: '2026-01-31', value: 100 },
        { date: '2026-12-31', value: 70 },
      ],
    },
  });
  await http(t, '/cost-rates', 'POST', {
    employeeId: ivan.id,
    amountPerMonth: 140000,
    amountPerHour: 833.33,
    currency: 'RUB',
    validFrom: '2026-01-16',
  });
  plan = await http(t, path);
  const curved = plan.projects.find((p) => p.id === a.id).rows.find((r) => r.employeeId === ivan.id);
  assert.equal(curved.months[0], 50);
  assert.ok(curved.costs[0] > 60000);
  await http(t, path + '/cell', 'PATCH', {
    projectId: a.id,
    employeeId: ivan.id,
    month: 12,
    expected: curved.months[11],
    percent: 75,
  });
  plan = await http(t, path);
  assert.equal(plan.projects.find((p) => p.id === a.id).costs[0], curved.costs[0]);
  const exported = await http(t, path + '/export'),
    newSession = await http(t, '/auth/projects', 'POST', { name: 'Reimport' });
  await apply(newSession.accessToken, path, exported);
  const again = await http(newSession.accessToken, path);
  assert.deepEqual(
    again.projects.map((p) => [p.name, p.costs, p.limit]),
    plan.projects.map((p) => [p.name, p.costs, p.limit]),
  );
  const fresh = new FormData();
  fresh.set('file', new Blob([exported]), 'fresh.xlsx');
  fresh.set('destination', 'new');
  const freshPreview = await http(t, path + '/preview', 'POST', fresh);
  fresh.set('digest', freshPreview.digest);
  const freshResult = await http(t, path + '/import', 'POST', fresh),
    retry = await http(t, path + '/import', 'POST', fresh);
  assert.equal(freshResult.workspaceId, retry.workspaceId);
  const freshToken = (await http(t, '/auth/projects/switch', 'POST', { projectId: freshResult.workspaceId }))
    .accessToken;
  assert.deepEqual(
    (await http(freshToken, path)).projects.map((p) => p.costs),
    plan.projects.map((p) => p.costs),
  );
  w.getWorksheet('Контроль сумм трудозатрат').getCell('B2').value = 0;
  await upload(t, path + '/preview', await w.xlsx.writeBuffer(), undefined, 400);
  if (process.env.RESOURCE_TEMPLATE) {
    const session = await http(t, '/auth/projects', 'POST', { name: 'Reference workbook' });
    const bytes = await readFile(process.env.RESOURCE_TEMPLATE);
    const result = await apply(session.accessToken, path, bytes);
    assert.deepEqual(result.counts, { employees: 8, projects: 2, assignments: 16 });
    const p = await http(session.accessToken, path);
    const exported = new ExcelJS.Workbook();
    await exported.xlsx.load(await http(session.accessToken, path + '/export'));
    assert.equal(exported.worksheets.length, 3);
    const original = new ExcelJS.Workbook();
    await original.xlsx.load(bytes);
    for (let i = 2; i <= 17; i++) {
      const row = original.worksheets[0].getRow(i),
        project = p.projects.find((project) => project.name === row.getCell(1).text);
      const person = p.employees.find((person) => person.name === row.getCell(3).text);
      const assignment = project.rows.find((a) => a.employeeId === person.id);
      assert.deepEqual(
        assignment.months,
        Array.from({ length: 12 }, (_, m) => Number(row.getCell(m + 5).value)),
      );
      assert.equal(Math.round(assignment.costs.reduce((x, y) => x + y, 0)), row.getCell(17).result);
    }
  }
});
