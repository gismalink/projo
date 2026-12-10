import { useEffect, useRef, useState } from 'react';
import type { ResourcePlan } from '@projo/shared';
import { API_URL, request, uploadResourcePlan } from '../../api/client';
import { requestSignal } from '../../api/session';
import { YearSwitcher } from '../YearSwitcher';
import { LoadControl, type LoadFilterCatalog } from './LoadControl';
import './resources.scss';

type Preview = { digest: string; counts: { employees: number; projects: number; assignments: number } };

type ResourcePanelProps = LoadFilterCatalog & {
  token: string;
  year: number;
  onYearChange: (year: number) => void;
  t: Record<string, string>;
};

export function ResourcePanel(props: ResourcePanelProps) {
  return (
    <section className="card resource-panel">
      <YearPlan key={props.year} {...props} />
    </section>
  );
}

function YearPlan({
  position,
  onShowEmployee,
  token,
  year,
  onYearChange,
  t,
  departments,
  roles,
}: ResourcePanelProps) {
  const path = '/resource-plan/' + year;
  const fileInput = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<ResourcePlan | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [pending, setPending] = useState<{ file: File; preview: Preview } | null>(null);
  const alive = useRef(false),
    locked = useRef(false);
  const sequence = useRef(0);
  async function reload() {
    const id = ++sequence.current;
    const result = await request<ResourcePlan>(path, {}, token);
    if (alive.current && id === sequence.current) setPlan(result);
  }
  useEffect(() => {
    alive.current = true;
    const changed = () =>
      void reload().catch((e) => {
        if (alive.current) setError(e.message);
      });
    changed();
    window.addEventListener('plan:changed', changed);
    return () => {
      window.removeEventListener('plan:changed', changed);
      alive.current = false;
    };
  }, [token, year]);
  async function run(task: () => Promise<void>, refresh = false, message = '') {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
      if (refresh) {
        await reload();
        setPending(null);
      }
      if (alive.current) setNotice(message);
    } catch (e) {
      if (alive.current) {
        setError(e instanceof Error ? e.message : 'Ошибка сохранения');
        if (refresh) {
          await reload().catch(() => {});
        }
      }
    } finally {
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function exportFile() {
    const r = await fetch(API_URL + path + '/export', {
      headers: { Authorization: 'Bearer ' + token },
      signal: requestSignal(token),
      cache: 'no-store',
    });
    if (!r.ok) throw Error('Не удалось выгрузить план (' + r.status + ')');
    const url = URL.createObjectURL(await r.blob()),
      a = document.createElement('a');
    a.href = url;
    a.download = 'Ресурсный план ' + year + '.xlsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function upload(file: File, digest?: string) {
    return uploadResourcePlan(file, year, token, digest);
  }
  const feedback = (
    <>
      <span role="status">{busy ? 'Сохранение или загрузка…' : notice}</span>
      {error && <p role="alert">{error}</p>}
    </>
  );
  const toolbar = (
    <header>
      {plan?.owner && (
        <>
          <button type="button" className="tab" disabled={busy} onClick={() => fileInput.current?.click()}>
            Импорт XLSX
          </button>
          <input
            ref={fileInput}
            hidden
            type="file"
            accept=".xlsx"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              setPending(null);
              if (file) void run(async () => setPending({ file, preview: await upload(file) }));
            }}
          />
        </>
      )}
      {plan?.owner && (
        <label className="resource-checkbox">
          <input
            type="checkbox"
            checked={!!plan.viewerFinancials}
            disabled={busy}
            onChange={(event) => {
              const viewerFinancials = event.target.checked;
              void run(async () => {
                await request(
                  path + '/settings',
                  { method: 'PATCH', body: JSON.stringify({ viewerFinancials }) },
                  token,
                );
              }, true);
            }}
          />
          Показывать наблюдателям оклады и бюджеты этого плана
        </label>
      )}
      <YearSwitcher year={year} onChange={onYearChange} t={t} min={1900} max={2200}>
        <button
          type="button"
          className="tab active"
          disabled={!plan || busy}
          onClick={() => void run(exportFile)}
        >
          Скачать XLSX
        </button>
      </YearSwitcher>
    </header>
  );
  if (!plan)
    return (
      <>
        {toolbar}
        {feedback}
        {!error ? 'Загрузка плана…' : <button onClick={() => void run(reload)}>Повторить</button>}
      </>
    );
  return (
    <>
      {toolbar}
      {feedback}
      {pending && (
        <aside>
          <strong>
            {pending.file.name} · {year}
          </strong>
          <p>
            Проектов {pending.preview.counts.projects}, сотрудников {pending.preview.counts.employees},
            назначений {pending.preview.counts.assignments}. Совпадающие записи будут обновлены в этом плане.
          </p>
          <button
            disabled={busy}
            onClick={() =>
              void run(
                async () => {
                  await upload(pending.file, pending.preview.digest);
                },
                true,
                'Импорт завершён',
              )
            }
          >
            Применить импорт
          </button>
          <button disabled={busy} onClick={() => setPending(null)}>
            Отмена
          </button>
        </aside>
      )}
      <LoadControl
        onShowEmployee={onShowEmployee}
        position={position}
        plan={plan}
        departments={departments}
        roles={roles}
        t={t}
      />
    </>
  );
}
