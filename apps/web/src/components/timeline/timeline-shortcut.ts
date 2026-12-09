type Key = Pick<
  KeyboardEvent,
  'defaultPrevented' | 'isComposing' | 'altKey' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'key' | 'code'
>;
export function timelineShortcut(event: Key, editing: boolean): 'undo' | 'redo' | null {
  if (
    editing ||
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.metaKey === event.ctrlKey
  )
    return null;
  // Physical codes also work with the Russian keyboard layout.
  if (event.code === 'KeyZ' || event.key.toLowerCase() === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (event.ctrlKey && !event.shiftKey && (event.code === 'KeyY' || event.key.toLowerCase() === 'y'))
    return 'redo';
  return null;
}
