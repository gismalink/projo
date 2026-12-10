import { useEffect, useState } from 'react';
import type { ResourcePlan } from '@projo/shared';
import { months, money, total } from './format';

function NumberField({
  value,
  label,
  disabled,
  max,
  onSave,
}: {
  value: number | null;
  label: string;
  disabled: boolean;
  max?: number;
  onSave: (n: number | null) => void;
}) {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  useEffect(() => setDraft(value == null ? '' : String(value)), [value]);
  return (
    <input
      type="number"
      step="0.01"
      min={0}
      max={max}
      aria-label={label}
      disabled={disabled}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.validity.valid) {
          e.currentTarget.reportValidity();
          setDraft(value == null ? '' : String(value));
          return;
        }
        const n = draft === '' ? (max === 100 ? 0 : null) : Number(draft);
        if (n !== value) onSave(n);
      }}
    />
  );
}

export function ResourceMatrix({
  plan,
  busy,
  revision,
  run,
  send,
}: {
  plan: ResourcePlan;
  busy: boolean;
  revision: number;
  run: (task: () => Promise<void>, refresh?: boolean, message?: string) => Promise<void>;
  send: (suffix: string, body: unknown) => Promise<unknown>;
}) {
  const { year } = plan;
  const people = new Map(plan.employees.map((e) => [e.id, e]));
  const [collapsed, setCollapsed] = useState<string[]>([]),
    [extra, setExtra] = useState<Record<string, string[]>>({});
  return (
    <>
      {plan.owner && (
        <label>
          <input
            type="checkbox"
            checked={!!plan.viewerFinancials}
            disabled={busy}
            onChange={(e) => {
              const show = e.target.checked;
              void run(async () => {
                await send('/settings', { viewerFinancials: show });
              }, true);
            }}
          />{' '}
          Показывать наблюдателям оклады и бюджеты этого плана
        </label>
      )}
      {!plan.projects.length && (
        <p>В этом году нет проектов. Создайте проект на таймлайне или импортируйте XLSX.</p>
      )}
      {!!plan.projects.length && (
        <div className="resource-scroll">
          <table>
            <thead>
              <tr>
                <th>Проект / сотрудник</th>
                <th>Отдел</th>
                {months.map((m) => (
                  <th key={m}>{m}, %</th>
                ))}
                {plan.financial && <th>За год, ₽</th>}
              </tr>
            </thead>
            {plan.projects.map((p) => {
              const isClosed = collapsed.includes(p.id),
                cost = p.costs ? total(p.costs) : null;
              const assigned = new Set(p.rows.map((r) => r.employeeId));
              const append = (extra[p.id] ?? []).filter((id) => !assigned.has(id));
              const rows = [
                ...p.rows,
                ...append.map((employeeId) => ({
                  employeeId,
                  months: Array(12).fill(0),
                  costs: Array(12).fill(0),
                })),
              ];
              return (
                <tbody key={p.id}>
                  <tr className="resource-group">
                    <th colSpan={14}>
                      <button
                        aria-expanded={!isClosed}
                        onClick={() =>
                          setCollapsed((v) => (isClosed ? v.filter((id) => id !== p.id) : [...v, p.id]))
                        }
                      >
                        {isClosed ? '▸' : '▾'} {p.name}
                      </button>{' '}
                      <small>Приоритет {p.priority}</small>
                    </th>
                    {plan.financial && <td>{money(cost)}</td>}
                  </tr>
                  {!isClosed && (
                    <>
                      {rows.map((r) => (
                        <tr key={r.employeeId}>
                          <th>{people.get(r.employeeId)?.name}</th>
                          <td>{people.get(r.employeeId)?.department || '—'}</td>
                          {r.months.map((v, m) => (
                            <td key={m}>
                              {people.get(r.employeeId)?.eligible[m] ? (
                                plan.editable ? (
                                  <NumberField
                                    key={revision}
                                    value={v}
                                    max={100}
                                    disabled={busy}
                                    label={[p.name, people.get(r.employeeId)?.name, months[m]].join(' · ')}
                                    onSave={(n) =>
                                      void run(
                                        async () => {
                                          await send('/cell', {
                                            projectId: p.id,
                                            employeeId: r.employeeId,
                                            month: m + 1,
                                            expected: v,
                                            percent: n,
                                          });
                                        },
                                        true,
                                        'Сохранено',
                                      )
                                    }
                                  />
                                ) : (
                                  v
                                )
                              ) : (
                                '—'
                              )}
                            </td>
                          ))}
                          {plan.financial && (
                            <td>
                              <details>
                                <summary>{money(total(r.costs!))}</summary>
                                {r.costs!.map((n, i) => (
                                  <div key={i}>
                                    {months[i]} {money(n)}
                                  </div>
                                ))}
                              </details>
                            </td>
                          )}
                        </tr>
                      ))}
                      {plan.editable && (
                        <tr>
                          <td colSpan={plan.financial ? 15 : 14}>
                            <select
                              aria-label={'Добавить сотрудника в ' + p.name}
                              value=""
                              onChange={(e) => {
                                const id = e.target.value;
                                if (id) setExtra((v) => ({ ...v, [p.id]: [...(v[p.id] ?? []), id] }));
                              }}
                            >
                              <option value="">Добавить сотрудника…</option>
                              {plan.employees
                                .filter(
                                  (e) =>
                                    e.eligible.some(Boolean) && !assigned.has(e.id) && !append.includes(e.id),
                                )
                                .map((e) => (
                                  <option key={e.id} value={e.id}>
                                    {e.name}
                                  </option>
                                ))}
                            </select>
                          </td>
                        </tr>
                      )}
                      {plan.financial && (
                        <>
                          <tr className="resource-subtotal">
                            <th colSpan={2}>Затраты, ₽</th>
                            {p.costs!.map((n, i) => (
                              <td key={i}>{money(n)}</td>
                            ))}
                            <td>{money(cost)}</td>
                          </tr>
                          <tr>
                            <td colSpan={15}>
                              <label>
                                Лимит на {year} год, ₽{' '}
                                {plan.owner ? (
                                  <NumberField
                                    key={revision}
                                    label={'Лимит ' + p.name}
                                    value={p.limit ?? null}
                                    disabled={busy}
                                    onSave={(limit) =>
                                      void run(
                                        async () => {
                                          await send('/settings', { projectId: p.id, limit });
                                        },
                                        true,
                                        'Лимит сохранён',
                                      )
                                    }
                                  />
                                ) : p.limit == null ? (
                                  'Не задан'
                                ) : (
                                  money(p.limit)
                                )}
                              </label>
                              {p.limit != null && cost !== null && (
                                <strong>
                                  {' '}
                                  · {cost > p.limit ? 'Превышение' : 'Остаток'}{' '}
                                  {money(Math.abs(cost - p.limit))}
                                </strong>
                              )}
                            </td>
                          </tr>
                        </>
                      )}
                    </>
                  )}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
    </>
  );
}
