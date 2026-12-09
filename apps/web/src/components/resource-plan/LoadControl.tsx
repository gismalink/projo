import { type MutableRefObject, useLayoutEffect, useRef, useState } from 'react';
import type { PlanPosition } from '../../view-memory';
import type { ResourcePlan } from '@projo/shared';
import type { DepartmentItem } from '../../api/client';
import type { Role } from '../../pages/app-types';
import { TeamFilterTags, type TeamFilterTag } from '../personnel/TeamFilterTags';
import { months } from './format';
export type LoadFilterCatalog = { position: MutableRefObject<PlanPosition>; departments: DepartmentItem[]; roles: Role[] };
export function LoadControl({
  position,
  plan,
  departments,
  roles,
  t,
}: LoadFilterCatalog & { plan: ResourcePlan; t: Record<string, string> }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [departmentId, setDepartmentId] = useState(() => {
    const saved = position.current.departmentId;
    return saved && plan.employees.some(e => (e.departmentId ?? 'unassigned') === saved && e.eligible.some(Boolean)) ? saved : null;
  });
  const [roleIds, setRoleIds] = useState(() =>
    (position.current.roles ?? []).filter(id => plan.employees.some(e => e.roleId === id && e.eligible.some(Boolean))),
  );
  const [onlyDiff, setOnlyDiff] = useState(() => position.current.onlyDiff ?? false);
  useLayoutEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = position.current.tableTop ?? 0;
    scrollRef.current.scrollLeft = position.current.tableLeft ?? 0;
    window.scrollTo(0, position.current.pageTop ?? 0);
  }, [position]);
  useLayoutEffect(() => {
    Object.assign(position.current, { departmentId, roles: roleIds, onlyDiff });
  }, [position, departmentId, roleIds, onlyDiff]);
  const [detail, setDetail] = useState<{ id: string; m: number } | null>(null);
  const eligible = plan.employees.filter((e) => e.eligible.some(Boolean));
  const departmentTags = new Map<string, TeamFilterTag>();
  const roleTags = new Map<string, TeamFilterTag>();
  for (const employee of eligible) {
    const id = employee.departmentId ?? 'unassigned';
    const department = departmentTags.get(id);
    if (department) department.count++;
    else
      departmentTags.set(id, {
        id,
        name: employee.department || 'Без отдела',
        count: 1,
        colorHex: departments.find((d) => d.id === id)?.colorHex,
      });
    const role = roleTags.get(employee.roleId);
    if (role) role.count++;
    else {
      const entry = roles.find((r) => r.id === employee.roleId);
      roleTags.set(employee.roleId, {
        id: employee.roleId,
        name: employee.role,
        shortName: entry?.shortName,
        colorHex: entry?.colorHex,
        count: 1,
      });
    }
  }
  const employees = eligible.filter(
    (e) =>
      (!departmentId || (e.departmentId ?? 'unassigned') === departmentId) &&
      (!roleIds.length || roleIds.includes(e.roleId)) &&
      (!onlyDiff || e.eligible.some((active, month) => active && e.totals[month] !== 100)),
  );
  const person = employees.find((e) => e.id === detail?.id);
  return (
    <>
      <div className="resource-filters" role="group" aria-label="Фильтры загрузки">
        <TeamFilterTags
          t={t}
          departments={[...departmentTags.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'))}
          roles={[...roleTags.values()].sort(
            (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'),
          )}
          department={departmentId}
          selectedRoles={roleIds}
          selectDepartment={(id) => {
            setDepartmentId(id);
            setDetail(null);
          }}
          toggleRole={(id) => {
            setRoleIds((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
            setDetail(null);
          }}
          clear={() => {
            setDepartmentId(null);
            setRoleIds([]);
            setDetail(null);
          }}
        />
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
      <div
        ref={scrollRef}
        className="resource-scroll"
        onScroll={event => {
          position.current.tableTop = event.currentTarget.scrollTop;
          position.current.tableLeft = event.currentTarget.scrollLeft;
        }}
      >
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
