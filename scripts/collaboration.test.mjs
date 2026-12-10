import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';

const base = process.env.E2E_API_URL;
const second = process.env.E2E_SECOND_URL || base;

async function call(
  host,
  token,
  path,
  method = 'GET',
  body,
  status = method === 'POST' && !path.startsWith('/presence/') ? 201 : 200,
) {
  const response = await fetch(host + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body),
  });
  const result = response.status === 204 ? null : await response.json();
  if (status === null) return response.status;
  assert.equal(
    response.status,
    status,
    method + ' ' + path + ' ' + response.status + ' ' + (result?.message ?? ''),
  );
  return result;
}
async function account(name) {
  const id = randomUUID();
  return call(base, null, '/auth/register', 'POST', {
    fullName: name,
    email: id + '@example.org',
    password: 'Test-' + id,
  });
}
async function frame(token, predicate) {
  const r = await fetch(second + '/collaboration/events', {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(8000),
  });
  assert.equal(r.status, 200);
  let buffer = '';
  for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
    const lines = (buffer + chunk).split('\n');
    buffer = lines.pop();
    for (const line of lines)
      if (line.startsWith('data:')) {
        const event = JSON.parse(line.slice(5));
        if (predicate(event)) return event;
      }
  }
  assert.fail('Unexpected end of event stream');
}
test(
  'two editors, independent months, conflicts, history, presence and reconnect',
  { skip: !base },
  async () => {
    const owner = await account('Editor One');
    const guest = await account('Editor Two');
    const plan = await call(base, owner.accessToken, '/auth/projects', 'POST', { name: 'Collaboration' });
    const a = call.bind(null, base, plan.accessToken);
    const projectId = plan.user.workspaceId;
    await a('/auth/projects/' + projectId + '/invite', 'POST', {
      email: guest.user.email,
      permission: 'editor',
    });
    const session = await call(second, guest.accessToken, '/auth/projects/switch', 'POST', { projectId });
    const b = call.bind(null, second, session.accessToken);
    await a('/roles/defaults', 'POST');
    const role = (await a('/roles'))[0];
    const employee = await a('/employees', 'POST', { fullName: 'Test Employee', roleId: role.id });
    const p = await a('/projects', 'POST', {
      name: 'Before',
      code: 'P',
      startDate: '2026-01-01',
      endDate: '2026-02-28',
    });
    const assignment = await a('/assignments', 'POST', {
      employeeId: employee.id,
      projectId: p.id,
      assignmentStartDate: '2026-01-01',
      assignmentEndDate: '2026-02-28',
      allocationPercent: 50,
    });
    const path = '/assignments/' + assignment.id;
    const project = '/projects/' + p.id;
    const patch = (client, version, month, old, value, status = 200) =>
      client(
        path + '?version=' + version,
        'PATCH',
        {
          column: {
            start: Date.UTC(2026, month, 1),
            end: Date.UTC(2026, month + 1, 0),
            expected: Array(month ? 28 : 31).fill(old),
            value,
          },
        },
        status,
      );
    const tab = randomUUID();
    await a('/presence/' + tab, 'POST');
    const otherTab = randomUUID();
    assert.equal((await b('/presence/' + otherTab, 'POST')).length, 2);
    await a('/collaboration/edit/' + tab, 'POST', { target: 'a:' + assignment.id });
    const initial = await frame(session.accessToken, (f) => f.edits.some((e) => e.tabId === tab));
    await a('/collaboration/edit/' + tab, 'POST', { target: null });
    const old = await a(project);
    await Promise.all([patch(a, assignment.version, 0, 50, 60), patch(b, assignment.version, 1, 50, 70)]);
    const merged = await b(path);
    assert.deepEqual(
      merged.loadProfile.points.map((p) => p.value),
      [60, 60, 70, 70],
    );
    await frame(session.accessToken, (f) => f.revision > initial.revision && !f.edits.length);
    const results = await Promise.all([
      patch(a, merged.version, 0, 60, 20, null),
      patch(b, merged.version, 0, 60, 80, null),
    ]);
    assert.deepEqual(results.sort(), [200, 409]);
    await a(path + '?version=' + merged.version, 'DELETE', undefined, 409);
    await a(project + '?version=' + old.version, 'PATCH', { name: 'Stale' }, 409);
    const now = await a(project);
    const preShift = await a(path);
    const shifted = await a(project + '?version=' + now.version, 'PATCH', {
      startDate: '2026-01-02',
      endDate: '2026-03-01',
      shiftAssignments: true,
    });
    await b(
      path + '?version=' + preShift.version,
      'PATCH',
      {
        column: {
          start: Date.UTC(2026, 1, 7),
          end: Date.UTC(2026, 1, 13),
          expected: Array(7).fill(70),
          value: 5,
        },
      },
      409,
    );
    await b(project + '?version=' + now.version, 'PATCH', { name: 'Stale' }, 409);
    assert.equal((await b(path)).assignmentStartDate.slice(0, 10), '2026-01-02');
    const history = () => a('/collaboration/history');
    const shift = (await history()).find((h) => h.operation === 'project.shift');
    await b('/collaboration/undo/' + shift.id, 'POST', undefined, 403);
    await a('/collaboration/undo/' + shift.id, 'POST');
    assert.equal((await b(path)).assignmentStartDate.slice(0, 10), '2026-01-01');
    await a(project + '?version=' + shifted.version, 'DELETE', undefined, 409);
    const current = await a(path);
    await patch(a, current.version, 1, 70, 45);
    const edit = (await history()).find((h) => h.operation === 'assignment.column' && h.canUndo);
    await patch(b, (await b(path)).version, 1, 45, 75);
    await a('/collaboration/undo/' + edit.id, 'POST', undefined, 409);
    await a(project + '?version=' + (await a(project)).version, 'DELETE');
    const deletion = (await history()).find((h) => h.operation === 'project.delete');
    await a('/collaboration/undo/' + deletion.id, 'POST');
    const restored = await b(path);
    assert.equal(restored.loadProfile.points.at(-1).value, 75);
    assert.notEqual(restored.version, current.version);
    const actions = () => a('/collaboration/actions');
    const undo = async () => a('/collaboration/undo/' + (await actions()).undo + '?latest=true', 'POST');
    const redo = async () => a('/collaboration/redo/' + (await actions()).redo, 'POST');
    assert.equal((await actions()).redo, deletion.id);
    await b('/collaboration/redo/' + deletion.id, 'POST', undefined, 409);
    await redo();
    await b(project, 'GET', undefined, 404);
    await undo();
    assert.equal((await b(path)).loadProfile.points.at(-1).value, 75);

    // Independent edits survive multiple undo/redo cycles, including a project move.
    await patch(a, (await a(path)).version, 1, 75, 30);
    assert.equal((await actions()).redo, null);
    await a('/collaboration/redo/' + deletion.id, 'POST', undefined, 409);
    await patch(a, (await a(path)).version, 1, 30, 40);
    await a(project + '?version=' + (await a(project)).version, 'PATCH', {
      startDate: '2026-01-03',
      endDate: '2026-03-02',
      shiftAssignments: true,
    });
    await undo();
    await undo();
    assert.equal((await b(path)).loadProfile.points.at(-1).value, 30);
    await undo();
    assert.equal((await b(path)).loadProfile.points.at(-1).value, 75);
    await redo();
    await redo();
    await redo();
    assert.equal((await b(path)).loadProfile.points.at(-1).value, 40);
    assert.equal((await b(path)).assignmentStartDate.slice(0, 10), '2026-01-03');
    await undo();
    await undo();
    const pending = (await actions()).redo;
    await patch(b, (await b(path)).version, 1, 30, 85);
    await a('/collaboration/redo/' + pending, 'POST', undefined, 409);
    assert.equal((await b(path)).loadProfile.points.at(-1).value, 85);

    const copy = await a(project + '/copy', 'POST', { name: 'Copy' });
    await undo();
    await redo();
    assert.equal((await b('/projects/' + copy.id)).assignments[0].loadProfile.points.at(-1).value, 85);
    const newProject = await a('/projects', 'POST', {
      code: 'U',
      name: 'Undo',
      startDate: '2026-01-01',
      endDate: '2026-02-28',
    });
    const child = await a('/assignments', 'POST', {
      projectId: newProject.id,
      employeeId: employee.id,
      assignmentStartDate: '2026-01-01',
      assignmentEndDate: '2026-02-28',
      allocationPercent: 15,
    });
    await undo();
    await undo();
    await redo();
    await redo();
    assert.equal(Number((await b('/assignments/' + child.id)).allocationPercent), 15);
    const childPath = '/assignments/' + child.id;
    await a(childPath + '?version=' + (await a(childPath)).version, 'DELETE');
    await undo();
    await redo();
    await b(childPath, 'GET', undefined, 404);
    const parentPath = '/projects/' + newProject.id;
    await b(parentPath + '?version=' + (await b(parentPath)).version, 'PATCH', {
      startDate: '2026-01-04',
      shiftAssignments: true,
    });
    await a('/collaboration/undo/' + (await actions()).undo, 'POST', undefined, 409);
    await a('/presence/' + tab, 'DELETE', undefined, 204);
    assert.equal((await b('/presence/' + otherTab, 'POST')).length, 1);
  },
);
