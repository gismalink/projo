import test from 'node:test';
import assert from 'node:assert/strict';
import { timelineShortcut } from '../src/components/timeline/timeline-shortcut.ts';

const z = { key: 'z', code: 'KeyZ', ctrlKey: false, metaKey: false, shiftKey: false };
test('Mac and Windows timeline shortcuts also work on Russian layouts', () => {
  for (const modifier of ['metaKey', 'ctrlKey']) {
    const event = { ...z, [modifier]: true, key: 'я' };
    assert.equal(timelineShortcut(event, false), 'undo');
    assert.equal(timelineShortcut({ ...event, shiftKey: true }, false), 'redo');
  }
  assert.equal(timelineShortcut({ ...z, code: 'KeyY', key: 'н', ctrlKey: true }, false), 'redo');
});
test('leave native editing, composition and unrelated hotkeys alone', () => {
  for (const flag of ['altKey', 'isComposing', 'defaultPrevented', 'metaKey']) {
    assert.equal(timelineShortcut({ ...z, ctrlKey: true, [flag]: true }, false), null);
  }
  assert.equal(timelineShortcut(z, false), null);
  assert.equal(timelineShortcut({ ...z, metaKey: true }, true), null);
  assert.equal(timelineShortcut({ ...z, ctrlKey: true, shiftKey: true }, true), null);
  assert.equal(timelineShortcut({ ...z, metaKey: true, key: 'y', code: 'KeyY' }, false), null);
});
