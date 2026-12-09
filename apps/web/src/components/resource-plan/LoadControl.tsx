import { type MutableRefObject, useLayoutEffect, useRef, useState } from 'react';
import type { PlanPosition } from '../../view-memory';
import type { ResourcePlan } from '@projo/shared';
import type { DepartmentItem } from '../../api/client';
import type { Role } from '../../pages/app-types';
import { TeamFilterTags, type TeamFilterTag } from '../personnel/TeamFilterTags';
import { Icon } from '../Icon';
import { defaultSort, groupLoad } from './load-groups';
import { months } from './format';
export type LoadFilterCatalog = {
  onShowEmployee: (id: string) => void;
  position: MutableRefObject<PlanPosition>;
  departments: DepartmentItem[];
  roles: Role[];
};
export function LoadControl({
  position,
  onShowEmployee,
  plan,
  departments,
  roles,
  t,
}: LoadFilterCatalog & { plan: ResourcePlan; t: Record<string, string> }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [departmentId, setDepartmentId] = useState(() => {
    const saved = position.current.departmentId;
    return saved &&
      plan.employees.some((e) => (e.departmentId ?? 'unassigned') === saved && e.eligible.some(Boolean))
      ? saved
      : null;
  });
  const [roleIds, setRoleIds] = useState(() =>
    (position.current.roles ?? []).filter((id) =>
      plan.employees.some((e) => e.roleId === id && e.eligible.some(Boolean)),
    ),
  );
  const [sort, setSort] = useState(() => position.current.loadSort ?? defaultSort);
  const [onlyDiff, setOnlyDiff] = useState(() => position.current.onlyDiff ?? false);
  useLayoutEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = position.current.tableTop ?? 0;
    scrollRef.current.scrollLeft = position.current.tableLeft ?? 0;
    window.scrollTo(0, position.current.pageTop ?? 0);
  }, [position]);
  useLayoutEffect(() => {
    Object.assign(position.current, { departmentId, roles: roleIds, onlyDiff, loadSort: sort });
  }, [position, departmentId, roleIds, onlyDiff, sort]);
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
        name: employee.department || t.unassignedDepartment,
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
  const groups = groupLoad(employees, sort, t.unassignedDepartment, onlyDiff);
  function sortButton(label: string, key: 'department' | number | null) {
    const active = key === 'department' || key === sort.month;
    const desc = key === 'department' ? sort.departmentDesc : sort.descending;
    const tooltip =
      typeof key === 'number'
        ? 'Сортировать по загрузке внутри отделов · ' + label
        : 'Сортировать по ' + (key === 'department' ? 'отделам' : 'имени');
    return (
      <button
        type="button"
        className="load-sort"
        data-tooltip={tooltip}
        aria-label={tooltip}
        onClick={() => {
          setSort((prev) =>
            key === 'department'
              ? { ...prev, departmentDesc: !prev.departmentDesc }
              : { ...prev, month: key, descending: prev.month === key ? !prev.descending : key !== null },
          );
          if (scrollRef.current) scrollRef.current.scrollTop = 0;
        }}
      >
        {label}
        <Icon
          name={active && desc ? 'arrow-down' : 'arrow-up'}
          size={12}
          className={active ? 'sorted' : 'unsorted'}
        />
      </button>
    );
  }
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
        onScroll={(event) => {
          position.current.tableTop = event.currentTarget.scrollTop;
          position.current.tableLeft = event.currentTarget.scrollLeft;
        }}
      >
        <table>
          <thead>
            <tr>
              <th scope="col" className="resource-person-cell">
                <div className="resource-identity">
                  {sortButton(t.department, 'department')}
                  {sortButton('Сотрудник', null)}
                </div>
              </th>
              {months.map((m, index) => (
                <th
                  scope="col"
                  key={m}
                  aria-sort={
                    sort.month === index ? (sort.descending ? 'descending' : 'ascending') : undefined
                  }
                >
                  {sortButton(m, index)}
                </th>
              ))}
              <th scope="col" className="resource-jump-cell" aria-label="Перейти на таймлайн" />
            </tr>
          </thead>
          {employees.length === 0 && (
            <tbody>
              <tr>
                <td colSpan={months.length + 2}>
                  {eligible.length
                    ? 'По выбранным фильтрам сотрудников нет.'
                    : 'В этом году нет сотрудников для планирования.'}
                </td>
              </tr>
            </tbody>
          )}
          {groups.map((group) => {
            const color = departmentTags.get(group.id)?.colorHex ?? '#64748b';
            return (
              <tbody key={group.id} aria-label={group.name}>
                <tr className="resource-group">
                  <th scope="rowgroup" colSpan={months.length + 2}>
                    <span>
                      <i style={{ backgroundColor: color }} />
                      {group.name}
                      <small>{group.members.length}</small>
                    </span>
                  </th>
                </tr>
                {group.members.map((e) => {
                  const role = roleTags.get(e.roleId)?.shortName || e.role;
                  const jump = 'Показать на скамейке в таймлайне · ' + e.name;
                  return (
                    <tr key={e.id} className="resource-person-row">
                      <th scope="row" className="resource-person-cell">
                        <div className="resource-identity">
                          <span className="resource-badges">
                            <span data-tooltip={t.role + ' · ' + e.role}>{role || '—'}</span>
                            <span data-tooltip={t.grade + ' · ' + (e.grade || '—')}>{e.grade || '—'}</span>
                          </span>
                          <span className="resource-name" data-tooltip={e.name}>
                            {e.name}
                          </span>
                        </div>
                      </th>
                      {e.totals.map((v, m) => (
                        <td key={m}>
                          {e.eligible[m] && (!onlyDiff || v !== 100) ? (
                            <button
                              type="button"
                              className={'load-value load-' + (v < 100 ? 'under' : v > 100 ? 'over' : 'full')}
                              aria-label={e.name + ' · ' + months[m] + ' · ' + v + '%'}
                              aria-pressed={detail?.id === e.id && detail.m === m}
                              onClick={() =>
                                setDetail(detail?.id === e.id && detail.m === m ? null : { id: e.id, m })
                              }
                            >
                              {v}%
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                      ))}
                      <td className="resource-jump-cell">
                        <button
                          className="resource-jump"
                          type="button"
                          data-tooltip={jump}
                          aria-label={jump}
                          onClick={() => onShowEmployee(e.id)}
                        >
                          <Icon name="arrow-up" size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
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
