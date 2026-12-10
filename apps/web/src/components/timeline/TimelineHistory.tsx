import { useEffect, useRef, useState } from 'react';
import { ApiError, request, sessionIsCurrent } from '../../api/client';
import { timelineShortcut } from './timeline-shortcut';
import { Icon } from '../Icon';

type Actions = { undo: string | null; redo: string | null };
type Props = { token: string; t: Record<string, string>; dragging: boolean };
const empty: Actions = { undo: null, redo: null };

export function TimelineHistory({ token, t, dragging }: Props) {
  const [actions, setActions] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const inFlight = useRef(false);
  const writing = useRef(false);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => {
    let retry: number | undefined;
    function refresh() {
      clearTimeout(retry);
      const seq = ++generation.current;
      void request<Actions>('/collaboration/actions', {}, token)
        .then((next) => {
          if (seq === generation.current) setActions(next);
        })
        .catch((e) => {
          if (seq !== generation.current || !sessionIsCurrent(token)) return;
          setActions(empty);
          if (!(e instanceof ApiError && [401, 403].includes(e.status)))
            retry = window.setTimeout(refresh, 3000);
        });
    }
    function onSave(event: Event) {
      writing.current = !!(event as CustomEvent).detail;
      setSaving(writing.current);
      if (!writing.current) refresh();
    }
    refresh();
    window.addEventListener('plan:changed', refresh);
    window.addEventListener('plan:history', refresh);
    window.addEventListener('plan:saving', onSave);
    return () => {
      generation.current++;
      clearTimeout(retry);
      window.removeEventListener('plan:changed', refresh);
      window.removeEventListener('plan:history', refresh);
      window.removeEventListener('plan:saving', onSave);
    };
  }, [token]);

  useEffect(() => {
    if (!error) return;
    const timeout = window.setTimeout(() => setError(''), 4500);
    return () => window.clearTimeout(timeout);
  }, [error]);

  async function perform(direction: keyof Actions) {
    const id = actions[direction];
    if (
      !id ||
      dragging ||
      inFlight.current ||
      writing.current ||
      document.querySelector('.assignment-column[data-active=true]')
    )
      return;
    inFlight.current = true;
    generation.current++;
    setBusy(true);
    setError('');
    try {
      const result = await request<Actions>(
        '/collaboration/' +
          direction +
          '/' +
          encodeURIComponent(id) +
          (direction === 'undo' ? '?latest=true' : ''),
        { method: 'POST' },
        token,
      );
      if (sessionIsCurrent(token)) setActions(result);
    } catch (e) {
      setError(
        e instanceof ApiError && [403, 409].includes(e.status)
          ? (t.timelineHistoryConflict ?? 'The plan has changed. Check its history.')
          : (t.timelineHistoryError ?? 'Could not update history. Try again.'),
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
      if (sessionIsCurrent(token)) window.dispatchEvent(new Event('plan:changed'));
    }
  }

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const editing =
        event.target instanceof Element &&
        !!event.target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox]',
        );
      const direction = timelineShortcut(event, editing);
      if (direction && document.querySelector('.modal-backdrop,dialog[open],[aria-modal=true]')) return;
      if (!direction) return;
      event.preventDefault();
      if (!event.repeat) void perform(direction);
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });
  return (
    <div className="timeline-history" aria-busy={busy}>
      {(['undo', 'redo'] as const).map((direction) => {
        const undo = direction === 'undo';
        const label = undo ? (t.timelineUndo ?? 'Undo my change') : (t.timelineRedo ?? 'Redo my change');
        const hint = undo ? (mac ? '⌘Z' : 'Ctrl+Z') : mac ? '⇧⌘Z' : 'Ctrl+Y / Ctrl+Shift+Z';
        return (
          <button
            key={direction}
            type="button"
            className="timeline-toolbar-icon-btn"
            data-action={direction}
            aria-label={label}
            data-tooltip={label + ' · ' + hint}
            aria-keyshortcuts={undo ? 'Meta+Z Control+Z' : 'Meta+Shift+Z Control+Y Control+Shift+Z'}
            disabled={busy || saving || dragging || !actions[direction]}
            onClick={() => void perform(direction)}
          >
            <Icon name={direction} />
          </button>
        );
      })}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
