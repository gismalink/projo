import { useState } from 'react';
import type { ResourcePlan } from '@projo/shared';
import { months } from './format';
export function LoadControl({ plan }: { plan: ResourcePlan }) {
  const people = new Map(plan.employees.map((e) => [e.id, e]));
  const [onlyDiff, setOnlyDiff] = useState(false),
    [detail, setDetail] = useState<{ id: string; m: number } | null>(null);
  return (
    <>
      <label>
        <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} /> Только
        отклонения
      </label>
      <div className="resource-scroll">
        <table>
          <thead>
            <tr>
              <th>Сотрудник</th>
              {months.map((m) => (
                <th key={m}>{m}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {plan.employees
              .filter((e) => e.eligible.some((active, i) => active && (!onlyDiff || e.totals[i] !== 100)))
              .map((e) => (
                <tr key={e.id}>
                  <th>{e.name}</th>
                  {e.totals.map((v, m) => (
                    <td key={m}>
                      {e.eligible[m] && (!onlyDiff || v !== 100) ? (
                        <button
                          className={'load-' + (v < 100 ? 'under' : v > 100 ? 'over' : 'full')}
                          onClick={() => setDetail({ id: e.id, m })}
                        >
                          {v}%
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {detail && (
        <aside>
          <h3>
            {people.get(detail.id)?.name} · {months[detail.m]} · {people.get(detail.id)?.totals[detail.m]}%
          </h3>
          {plan.projects.flatMap((p) =>
            p.rows
              .filter((r) => r.employeeId === detail.id && r.months[detail.m] > 0)
              .map((r) => (
                <p key={p.id}>
                  {p.name} · {r.months[detail.m]}%
                </p>
              )),
          )}
          {people.get(detail.id)?.totals[detail.m] === 0 && <p>Назначений нет</p>}
        </aside>
      )}
    </>
  );
}
