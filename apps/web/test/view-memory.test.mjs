import assert from 'node:assert/strict';
import test from 'node:test';
import { readView, saveView } from '../src/view-memory.ts';

const view = {
  userId: 'user1', workspaceId: 'plan1', tab: 'timeline', resources: false, year: 2028,
  order: ['b', 'a'], expanded: ['b'], fromHome: false,
  position: { benchTop: 140, projectsTop: 350, step: 30, columns: true, roles: ['designer'] },
};

test('a saved plan is scoped to the signed-in user and can be cleared', () => {
  let data;
  globalThis.sessionStorage = {
    getItem: () => data,
    setItem: (_, value) => { data = value; },
    removeItem: () => { data = null; },
  };
  saveView(view);
  assert.deepEqual(readView('user1'), view);
  assert.equal(readView('user2'), null);
  saveView(null);
  assert.equal(readView('user1'), null);
});

test('missing browser storage, broken data and invalid navigation are ignored', () => {
  delete globalThis.sessionStorage;
  assert.doesNotThrow(() => saveView(view));
  assert.equal(readView('user1'), null);
  for (const data of ['{', ...[
    { tab: 'unknown' }, { year: 0 }, { expanded: [1] }, { order: ['a', 'a'] },
    { position: { roles: 'invalid' } }, { position: { step: 3 } },
  ].map(change => JSON.stringify({ ...view, ...change }))]) {
    globalThis.sessionStorage = { getItem: () => data };
    assert.equal(readView('user1'), null);
  }
  delete globalThis.sessionStorage;
});
