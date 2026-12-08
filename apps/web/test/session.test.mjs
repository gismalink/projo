import assert from 'node:assert/strict';
import test from 'node:test';
import { canReadRates, requestSignal, sessionIsCurrent, setApiSession } from '../src/api/session.ts';

test('a switch or logout cancels pending requests and discards financial access', () => {
  setApiSession({ accessToken: 'first', user: { role: 'ADMIN' } });
  const first = requestSignal('first');
  assert.equal(canReadRates('first'), true);
  setApiSession({ accessToken: 'second', user: { role: 'ADMIN', workspaceRole: 'EDITOR' } });
  assert.equal(first.aborted, true);
  assert.throws(() => requestSignal('first'), { name: 'AbortError' });
  assert.equal(sessionIsCurrent('first'), false);
  assert.equal(canReadRates('second'), false);
  const second = requestSignal('second');
  setApiSession(null);
  assert.equal(second.aborted, true);
  assert.throws(() => requestSignal('second'), { name: 'AbortError' });
  assert.equal(requestSignal('identity', true).aborted, false);
  assert.equal(canReadRates('second'), false);
});
