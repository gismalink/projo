import { useState } from 'react';
import type { ResourcePlan } from '@projo/shared';
import { months } from './format';
export function LoadControl({ plan }: { plan: ResourcePlan }) {
  const [departmentId, setDepartmentId] = useState('');
  const [roleId, setRoleId] = useState('');
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [detail, setDetail] = useState<{ id: string; m: number } | null>(null);
  const eligible = plan.employees.filter((e) => e.eligible.some(Boolean));
  const departments = new Map(
    eligible.filter((e) => e.departmentId !== null).map((e) => [e.departmentId!, e.department]),
  );
  const roles = new Map(eligible.map((e) => [e.roleId, e.role]));
  const employees = eligible.filter(
    (e) =>
      (!departmentId || (e.departmentId ?? 'unassigned') === departmentId) &&
      (!roleId || e.roleId === roleId) &&
      (!onlyDiff || e.eligible.some((active, month) => active && e.totals[month] !== 100)),
  );
  const person = employees.find((e) => e.id === detail?.id);
  const byName = (a: [string, string], b: [string, string]) => a[1].localeCompare(b[1], 'ru');
  return (
    <>
      <div className="resource-filters" role="group" aria-label="Фильтры загрузки">
        <label>
          Отдел
          <select
            value={departmentId}
            onChange={(event) => {
              setDepartmentId(event.target.value);
              setDetail(null);
            }}
          >
            <option value="">Все отделы</option>
            {[...departments].sort(byName).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            {eligible.some((e) => !e.departmentId) && <option value="unassigned">Без отдела</option>}
          </select>
        </label>
        <label>
          Роль
          <select
            value={roleId}
            onChange={(event) => {
              setRoleId(event.target.value);
              setDetail(null);
            }}
          >
            <option value="">Все роли</option>
            {[...roles].sort(byName).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="resource-checkbox">
          <input
            type="checkbox"
            checked={onlyDiff}
            onChange={(event) => {
              setOnlyDiff(event.target.checked);
              setDetail(null);
            }}
          />
          Только отклонения
        </label>
      </div>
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
            {employees.length === 0 && (
              <tr>
                <td colSpan={months.length + 1}>
                  {eligible.length
                    ? 'По выбранным фильтрам сотрудников нет.'
                    : 'В этом году нет сотрудников для планирования.'}
                </td>
              </tr>
            )}
            {employees.map((e) => (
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
      {detail && person && (
        <aside>
          <h3>
            {person.name} · {months[detail.m]} · {person.totals[detail.m]}%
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
          {person.totals[detail.m] === 0 && <p>Назначений нет</p>}
        </aside>
      )}
    </>
  );
}
