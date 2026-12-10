import { useEffect, useRef, useState } from 'react';
import { API_URL, request } from '../../api/client';
import { toInitials } from '../initials';
import './collaboration.scss';

type Edit = { target: string; name: string; tabId: string; userId: string };
type Frame = { revision: number; edits: Edit[]; target?: string; closed?: boolean };
type Snapshot = {
  assignments?: number;
  projects?: number;
  employees?: number;
  year?: number;
  code?: string;
  name?: string;
  startDate?: string;
  endDate?: string;
  assignmentStartDate?: string;
  assignmentEndDate?: string;
  allocationPercent?: string;
  loadProfile?: { points?: { date: string; value: number }[] };
};
type Entry = {
  subject?: string;
  id: string;
  author: string;
  createdAt: string;
  operation: string;
  before: Snapshot | null;
  after: Snapshot | null;
  canUndo: boolean;
  undone: boolean;
};
const labels: Record<string, string> = {
  'assignment.column': 'Нагрузка за период',
  'assignment.create': 'Назначение добавлено',
  'assignment.update': 'Нагрузка изменена',
  'assignment.delete': 'Назначение удалено',
  'project.create': 'Проект создан',
  'project.update': 'Проект изменён',
  'project.shift': 'Проект перенесён',
  'project.copy': 'Копия проекта',
  'project.delete': 'Проект удалён',
  'import.xlsx': 'Импорт XLSX',
  'import.company': 'Импорт компании',
  'resource.transfer': 'Замена',
  'resource.undo': 'Отмена замены',
  'project.addMember': 'Участник добавлен',
  'project.removeMember': 'Участник удалён',
};
function describe(row: Snapshot | null) {
  if (!row) return '—';
  return [
    row.year,
    row.code,
    row.name,
    row.projects != null ? 'Проектов ' + row.projects : null,
    row.employees != null ? 'Сотрудников ' + row.employees : null,
    row.assignments != null ? 'Назначений ' + row.assignments : null,
    (row.startDate ?? row.assignmentStartDate)?.slice(0, 10),
    (row.endDate ?? row.assignmentEndDate)?.slice(0, 10),
    row.allocationPercent != null ? row.allocationPercent + '%' : null,
    row.loadProfile?.points
      ?.map((p) => p.date.slice(0, 10) + ' ' + Number(p.value.toFixed(2)) + '%')
      .join(', '),
  ]
    .filter(Boolean)
    .join(' · ');
}

async function stream(token: string, signal: AbortSignal, receive: (frame: Frame) => void) {
  const response = await fetch(API_URL + '/collaboration/events', {
    headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' },
    signal,
    cache: 'no-store',
  });
  if (!response.ok || !response.body) throw Error('SSE ' + response.status);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop()!;
      for (const line of lines) if (line.startsWith('data:')) receive(JSON.parse(line.slice(5)));
    }
  } finally {
    await reader.cancel();
  }
}

export function Collaboration({ token, tabId }: { token: string; tabId: string }) {
  const [connected, setConnected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const panel = useRef<HTMLDetailsElement>(null);
  const lastRequest = useRef(0);
  async function loadHistory() {
    const seq = ++lastRequest.current;
    try {
      const rows = await request<Entry[]>('/collaboration/history', {}, token);
      if (seq === lastRequest.current) setHistory(rows);
    } catch {
      setError('Не удалось загрузить историю');
    }
  }
  async function undo(id: string) {
    setError('');
    try {
      await request('/collaboration/undo/' + id, { method: 'POST' }, token);
      window.dispatchEvent(new Event('plan:changed'));
      await loadHistory();
    } catch {
      setError('Отмена невозможна. Проверьте, не изменилась ли запись.');
    }
  }

  useEffect(() => {
    let controller: AbortController | undefined;
    let retry = 0,
      revision = -1,
      dirty = false,
      writing = false,
      active = '',
      pointer = false,
      focused = '';
    let lastTarget = '',
      flashUntil = 0,
      lastHeartbeat = 0;
    let edits: Edit[] = [];
    const marked = new Set<HTMLElement>();
    function clear() {
      for (const el of marked) {
        delete el.dataset.editor;
        delete el.dataset.saved;
        el.style.removeProperty('--editor-color');
      }
      marked.clear();
    }
    function locate(target: string) {
      const find = (id: string) =>
        document.querySelector<HTMLElement>('[data-plan-target="' + CSS.escape(id) + '"]');
      return find(target) ?? find(target.split(':').slice(0, 2).join(':'));
    }
    function paint() {
      clear();
      if (lastTarget && Date.now() < flashUntil) {
        const el = locate(lastTarget);
        if (el) {
          el.dataset.saved = 'true';
          marked.add(el);
        }
      }
      for (const edit of edits) {
        if (edit.tabId === tabId) continue;
        const el = locate(edit.target);
        if (!el) continue;
        el.dataset.editor = toInitials(edit.name);
        el.style.setProperty(
          '--editor-color',
          'hsl(' +
            Array.from(edit.userId).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0) +
            ' 65% 35%)',
        );
        marked.add(el);
      }
    }
    function flush() {
      if (!dirty || pointer || focused || writing || document.hidden) return;
      dirty = false;
      window.dispatchEvent(new Event('plan:changed'));
      if (panel.current?.open) void loadHistory();
    }
    function receive(frame: Frame) {
      if (frame.closed) {
        setConnected(false);
        clear();
        return;
      }
      setConnected(true);
      edits = frame.edits;
      if (revision !== frame.revision) {
        if (revision >= 0 && frame.target) {
          lastTarget = frame.target;
          flashUntil = Date.now() + 2200;
        }
        revision = frame.revision;
        dirty = true;
      }
      flush();
      paint();
    }
    function connect() {
      controller?.abort();
      window.clearTimeout(retry);
      if (document.hidden) return;
      const next = new AbortController();
      controller = next;
      void stream(token, next.signal, receive)
        .catch(() => {})
        .finally(() => {
          if (next.signal.aborted) return;
          setConnected(false);
          edits = [];
          clear();
          retry = window.setTimeout(connect, 2500);
        });
    }
    let updates = Promise.resolve();
    function edit(target: string, force = false) {
      if (target === active && !force) return;
      active = target;
      lastHeartbeat = Date.now();
      updates = updates
        .then(async () => {
          await request(
            '/collaboration/edit/' + tabId,
            { method: 'POST', body: JSON.stringify({ target: target || null }) },
            token,
          );
        })
        .catch(() => {});
    }
    const target = (e: Event) =>
      e.target instanceof Element
        ? (e.target.closest<HTMLElement>('[data-plan-target]')?.dataset.planTarget ?? '')
        : '';
    function down(e: PointerEvent) {
      if (
        !(e.target instanceof Element) ||
        !e.target.closest('.assignment-column,.assignment-curve-point,.period-control,.assignment-column-add')
      )
        return;
      pointer = true;
      edit(target(e));
    }
    function up() {
      pointer = false;
      edit(focused);
    }
    function focus(e: FocusEvent) {
      focused = e.target instanceof Element && e.target.closest('.project-edit-popover') ? target(e) : '';
      if (!pointer) edit(focused);
    }
    function blur() {
      focused = '';
      if (!pointer) edit('');
    }
    function savingChanged(e: Event) {
      writing = !!(e as CustomEvent).detail;
      setSaving(writing);
    }
    function visibility() {
      if (document.hidden) {
        pointer = false;
        blur();
        clear();
      }
      connect();
    }
    const clock = window.setInterval(() => {
      if (active && Date.now() - lastHeartbeat > 3600) edit(active, true);
      flush();
      if (marked.size || edits.length || flashUntil > Date.now()) paint();
    }, 500);
    window.addEventListener('plan:saving', savingChanged);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', blur);
    window.addEventListener('blur', up);
    window.addEventListener('pageshow', connect);
    connect();
    return () => {
      controller?.abort();
      clear();
      clearInterval(clock);
      clearTimeout(retry);
      window.removeEventListener('plan:saving', savingChanged);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', blur);
      window.removeEventListener('blur', up);
      window.removeEventListener('pageshow', connect);
    };
  }, [token, tabId]);

  return (
    <details
      ref={panel}
      className="plan-history"
      onToggle={(e) => {
        if (e.currentTarget.open) {
          setError('');
          void loadHistory();
        }
      }}
    >
      <summary data-online={connected} title="История изменений">
        {saving ? 'Сохранение…' : connected ? 'История' : 'Подключение…'}
      </summary>
      <section>
        <button
          type="button"
          onClick={() => {
            if (panel.current) panel.current.open = false;
          }}
        >
          Закрыть
        </button>
        <strong>Последние изменения</strong>
        {error && <p role="alert">{error}</p>}
        {!history.length && <p>Пока нет изменений</p>}
        {history.map((row) => (
          <article key={row.id}>
            <small>
              {row.author} · {new Date(row.createdAt).toLocaleString()}
            </small>
            <div>
              {row.operation.startsWith('undo.') ? 'Отмена · ' : row.operation.startsWith('redo.') ? 'Повтор · ' : ''}
              {labels[row.operation.replace(/^(undo|redo)\./, '')] ?? row.operation}
            </div>
            {row.subject && <div>{row.subject}</div>}
            {(row.before || row.after) && (
              <details>
                <summary>До и после</summary>
                <p>{describe(row.before)}</p>
                <p>{describe(row.after)}</p>
              </details>
            )}
            {row.canUndo && (
              <button type="button" onClick={() => void undo(row.id)}>
                Отменить мою правку
              </button>
            )}
            {row.undone && <small>Отменено</small>}
          </article>
        ))}
      </section>
    </details>
  );
}
