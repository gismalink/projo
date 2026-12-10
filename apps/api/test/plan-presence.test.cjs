const assert = require('node:assert/strict');
const test = require('node:test');
require('ts-node').register({ project: require.resolve('../tsconfig.json'), transpileOnly: true });
const { PlanPresenceService } = require('../src/auth/plan-presence.service');

function setup() {
  const members = new Map([['a', 'ADMIN'], ['b', 'EDITOR'], ['c', 'VIEWER']]);
  const tabs = new Map();
  const key = row => JSON.stringify([row.workspaceId,row.userId,row.tabId]);
  const presence = new PlanPresenceService({
    planTab: {
      upsert({create}) { tabs.set(key(create),create); },
      deleteMany({where}) { if (where.tabId) tabs.delete(key(where)); },
      findMany({where}) { return [...tabs.values()].filter(t=>t.workspaceId===where.workspaceId); },
    },
    workspaceMember: {
      findMany({ where }) {
        return where.userId.in.filter(id => members.has(id)).map(userId => ({
          userId, role: members.get(userId), user: { fullName: 'Name ' + userId },
        }));
      },
    },
  });
  return { presence, members };
}

test('presence stays in the current plan and counts a visitor once until their last tab leaves', async () => {
  const { presence } = setup();
  await presence.visit('plan', 'a', 'one');
  await presence.visit('plan', 'a', 'two');
  await presence.visit('other', 'c', 'one');
  const list = () => presence.visit('plan', 'b', 'one');
  assert.deepEqual(await list(), [
    { userId: 'a', fullName: 'Name a', canEdit: true },
    { userId: 'b', fullName: 'Name b', canEdit: true },
  ]);
  await presence.leave('plan', 'a', 'one');
  assert.equal((await list()).length, 2);
  await presence.leave('plan', 'a', 'two');
  assert.deepEqual((await list()).map(p => p.userId), ['b']);
});

test('presence follows current permissions and drops revoked members', async () => {
  const { presence, members } = setup();
  await presence.visit('plan', 'c', 'one');
  const list = () => presence.visit('plan', 'a', 'two');
  assert.equal((await list()).find(p => p.userId === 'c').canEdit, false);
  members.set('c', 'EDITOR');
  assert.equal((await list()).find(p => p.userId === 'c').canEdit, true);
  members.delete('c');
  assert.deepEqual((await list()).map(p => p.userId), ['a']);
});
