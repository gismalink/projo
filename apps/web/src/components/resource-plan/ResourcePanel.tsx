import { useEffect, useRef, useState } from 'react';
import type { ResourcePlan, ResourceTransfer } from '@projo/shared';
import { api, API_URL, request, uploadResourcePlan } from '../../api/client';
import { requestSignal } from '../../api/session';
import { ResourceMatrix } from './ResourceMatrix';
import { LoadControl } from './LoadControl';
import { PersonForm } from './PersonForm';
import { amount, months, money } from './format';
import './resources.scss';

const tabs = ['Назначения', 'Контроль загрузки', 'Сотрудники', 'Замены'] as const;
type Preview = { digest: string; counts: { employees: number; projects: number; assignments: number } };

export function ResourcePanel({ token, initialYear }: { token: string; initialYear: number }) {
  const [year, setYear] = useState(initialYear);
  return (
    <section className="resource-panel">
      <header>
        <h2>Ресурсный план</h2>
        <label>
          Год{' '}
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: 301 }, (_, i) => 1900 + i).map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
      </header>
      <YearPlan key={year} token={token} year={year} />
    </section>
  );
}
function YearPlan({ token, year }: { token: string; year: number }) {
  const path = '/resource-plan/' + year;
  const [plan, setPlan] = useState<ResourcePlan | null>(null),
    [tab, setTab] = useState<(typeof tabs)[number]>('Назначения');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [personId, setPersonId] = useState(''),
    [month, setMonth] = useState(1);
  const [offers, setOffers] = useState<ResourceTransfer[] | null>(null),
    [choice, setChoice] = useState<ResourceTransfer | null>(null),
    [volume, setVolume] = useState('');
  const [pending, setPending] = useState<{ file: File; preview: Preview } | null>(null);
  const [revision, setRevision] = useState(0);
  const alive = useRef(false),
    locked = useRef(false);
  async function reload() {
    const result = await request<ResourcePlan>(path, {}, token);
    if (alive.current) setPlan(result);
  }
  useEffect(() => {
    alive.current = true;
    void reload().catch((e) => {
      if (alive.current) setError(e.message);
    });
    return () => {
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
        setOffers(null);
        setChoice(null);
        setPending(null);
      }
      if (alive.current) setNotice(message);
    } catch (e) {
      if (alive.current) {
        setError(e instanceof Error ? e.message : 'Ошибка сохранения');
        if (refresh) {
          setRevision((v) => v + 1);
          await reload().catch(() => {});
          setOffers(null);
          setChoice(null);
        }
      }
    } finally {
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const send = (suffix: string, body: unknown, method = 'PATCH') =>
    request(path + suffix, { method, body: JSON.stringify(body) }, token);
  const findOffers = () =>
    run(async () => {
      setChoice(null);
      setOffers(await request<ResourceTransfer[]>(path + '/proposals/' + month, {}, token));
    });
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
  if (!plan)
    return (
      <>
        {feedback}
        {!error ? 'Загрузка плана…' : <button onClick={() => void run(reload)}>Повторить</button>}
      </>
    );
  const people = new Map(plan.employees.map((e) => [e.id, e]));
  const person = people.get(personId) || plan.employees[0];
  return (
    <>
      <div className="resource-tools">
        <div role="group" aria-label="Раздел плана">
          {tabs.map((t) => (
            <button key={t} aria-pressed={t === tab} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
        <button disabled={busy} onClick={() => void run(exportFile)}>
          Скачать XLSX
        </button>
        {plan.owner && (
          <label>
            Импорт XLSX{' '}
            <input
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
          </label>
        )}
      </div>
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
      {tab === 'Назначения' && <ResourceMatrix {...{ plan, busy, revision, send, run }} />}
      {tab === 'Контроль загрузки' && <LoadControl plan={plan} />}
      {tab === 'Сотрудники' && (
        <>
          <label>
            Сотрудник{' '}
            <select value={person?.id ?? ''} onChange={(e) => setPersonId(e.target.value)}>
              {plan.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          {person && (
            <PersonForm
              key={[person.id, person.hiredOn, person.leftOn, revision].join('/')}
              person={person}
              owner={plan.owner}
              busy={busy}
              saveDates={(a, b) =>
                void run(
                  async () => {
                    await request(
                      '/resource-plan/employee/' + person.id + '/dates',
                      { method: 'PATCH', body: JSON.stringify({ hiredOn: a || null, leftOn: b || null }) },
                      token,
                    );
                  },
                  true,
                  'Даты сохранены',
                )
              }
              saveSalary={(n, from) =>
                void run(
                  async () => {
                    await api.createCostRate(
                      {
                        employeeId: person.id,
                        amountPerMonth: n,
                        amountPerHour: amount(n / 168),
                        validFrom: from,
                        currency: 'RUB',
                      },
                      token,
                    );
                  },
                  true,
                  'Оклад сохранён',
                )
              }
            />
          )}
        </>
      )}
      {tab === 'Замены' && (
        <>
          <div className="resource-tools">
            <label>
              Месяц{' '}
              <select
                value={month}
                disabled={busy}
                onChange={(e) => {
                  setMonth(Number(e.target.value));
                  setOffers(null);
                  setChoice(null);
                }}
              >
                {months.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={busy} onClick={findOffers}>
              Подобрать замены
            </button>
            {plan.editable && plan.lastTransfer && (
              <button
                disabled={busy}
                onClick={() =>
                  void run(
                    async () => {
                      await send('/undo/' + plan.lastTransfer, {}, 'POST');
                    },
                    true,
                    'Замена отменена',
                  )
                }
              >
                Отменить последнюю замену
              </button>
            )}
          </div>
          {offers && !offers.length && <p>Для выбранного месяца подходящих замен нет.</p>}
          {offers?.map((s) => (
            <p key={[s.projectId, s.from, s.to].join('/')}>
              <button
                disabled={busy}
                onClick={() => {
                  setChoice(s);
                  setVolume(String(s.amount));
                }}
              >
                {plan.projects.find((p) => p.id === s.projectId)?.name} · {people.get(s.from)?.name} →{' '}
                {people.get(s.to)?.name}
              </button>
              {' ' +
                s.amount +
                ' п. п. · ' +
                (s.exact ? 'Точное совпадение' : 'Неточное совпадение') +
                ' · ' +
                (s.reason === 'load' ? 'Перегруз' : 'Превышение бюджета')}
            </p>
          ))}
          {choice && (
            <aside>
              <h3>Перенос нагрузки</h3>
              <label>
                Объём, п. п.{' '}
                <input
                  type="number"
                  min=".01"
                  max="100"
                  step=".01"
                  value={volume}
                  onChange={(e) => setVolume(e.target.value)}
                />
              </label>
              {Number(volume) !== choice.amount ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const q = (await send(
                        '/quote',
                        { ...choice, amount: Number(volume) },
                        'POST',
                      )) as ResourceTransfer | null;
                      if (!q) throw Error('Такой объём недоступен. Проверьте долю и свободную загрузку.');
                      setChoice(q);
                    })
                  }
                >
                  Пересчитать предложение
                </button>
              ) : (
                <>
                  <p>
                    {people.get(choice.from)?.name}: {choice.sourceLoad}% →{' '}
                    {amount(choice.sourceLoad - choice.amount)}% · {people.get(choice.to)?.name}:{' '}
                    {choice.targetLoad}% → {amount(choice.targetLoad + choice.amount)}%
                  </p>
                  {plan.financial && <p>Изменение бюджета · {money(choice.budgetDelta)}</p>}
                  {plan.editable && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(
                          async () => {
                            await send('/transfer', choice, 'POST');
                          },
                          true,
                          'Замена применена',
                        )
                      }
                    >
                      Подтвердить замену
                    </button>
                  )}
                </>
              )}
            </aside>
          )}
        </>
      )}
    </>
  );
}
