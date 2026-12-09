import { type CSSProperties, type RefObject, useRef, useState } from 'react';
import { Icon } from '../Icon';

function benchName(fullName: string) {
  const [surname, name] = fullName.trim().split(/\s+/);
  return name ? name[0].toUpperCase() + '.' + surname : surname;
}

function normalizeName(value: string) {
  return value.toLowerCase().replace(/ё/g, 'е');
}

type BenchMember = {
  id: string;
  fullName: string;
  grade?: string | null;
  roleName: string;
  annualLoadPercent: number;
};

type BenchGroup = {
  departmentName: string;
  color: string;
  members: BenchMember[];
};

type BenchColumnProps = {
  benchRef: RefObject<HTMLElement>;
  onScroll: (top: number) => void;
  t: Record<string, string>;
  benchGroups: BenchGroup[];
  canDragMembers: boolean;
  selectedEmployeeId: string;
  selectedDepartmentName: string;
  hoveredEmployeeId: string;
  onToggleEmployeeFilter: (employeeId: string) => void;
  onToggleDepartmentFilter: (departmentName: string) => void;
  onHoverEmployee: (employeeId: string) => void;
  onMemberDragStart: (employeeId: string) => void;
  onMemberDragEnd: () => void;
};

export function BenchColumn(props: BenchColumnProps) {
  const {
    t,
    benchGroups,
    canDragMembers,
    selectedEmployeeId,
    selectedDepartmentName,
    hoveredEmployeeId,
    onToggleEmployeeFilter,
    onToggleDepartmentFilter,
    onHoverEmployee,
    onMemberDragStart,
    onMemberDragEnd,
  } = props;

  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const terms = normalizeName(query).split(/[.\s]+/).filter(Boolean);
  const groups = terms.length ? benchGroups.map(group => ({
    ...group,
    members: group.members.filter(member => {
      const name = normalizeName(member.fullName);
      return terms.every(term => name.includes(term));
    }),
  })).filter(group => group.members.length) : benchGroups;

  function updateSearch(value: string) {
    setQuery(value);
    const bench = props.benchRef.current;
    if (bench) bench.scrollTop = 0;
  }

  return (
    <aside ref={props.benchRef} className="bench-column" aria-label={t.bench} onScroll={event => props.onScroll(event.currentTarget.scrollTop)}>
      <div className="bench-search">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          placeholder={t.benchSearch ?? t.searchParticipants}
          aria-label={t.benchSearch ?? t.searchParticipants}
          value={query}
          onChange={event => updateSearch(event.currentTarget.value)}
        />
        {query && (
          <button
            type="button"
            className="bench-filter-clear-btn"
            aria-label={t.clearBenchSearch ?? t.clearFilter}
            title={t.clearBenchSearch ?? t.clearFilter}
            onClick={() => {
              updateSearch('');
              inputRef.current?.focus();
            }}
          >
            <Icon name="x" size={14} />
          </button>
        )}
      </div>
      {groups.length === 0 ? (
        <p className="muted" role="status">{terms.length ? (t.benchNoMatches ?? t.noParticipantsFound) : '—'}</p>
      ) : (
        groups.map((group) => {
          const isDepartmentSelected = selectedDepartmentName === group.departmentName;
          return (
            <section
              key={group.departmentName}
              className={isDepartmentSelected ? 'bench-group selected' : 'bench-group'}
              style={{ '--department-color': group.color } as CSSProperties}
            >
              <button
                type="button"
                className="bench-group-title"
                onClick={() => onToggleDepartmentFilter(group.departmentName)}
                aria-label={group.departmentName}
              >
                <span className="bench-group-title-text">{group.departmentName}</span>
                {isDepartmentSelected ? (
                  <span className="bench-group-selected" aria-hidden="true">
                    <Icon name="check" size={12} />
                  </span>
                ) : null}
              </button>
              <div className="bench-members">
              {group.members.map((member) => {
                const isSelected = selectedEmployeeId === member.id;
                const isActive = isSelected || hoveredEmployeeId === member.id;

                return (
                  <button
                    type="button"
                    key={member.id}
                    className={isActive ? 'bench-member active' : 'bench-member'}
                    draggable={canDragMembers}
                    aria-pressed={isSelected}
                    aria-label={member.fullName}
                    title={`${member.fullName}${member.grade ? ` · ${member.grade}` : ''} · ${member.roleName} · ${member.annualLoadPercent}%`}
                    onClick={() => onToggleEmployeeFilter(member.id)}
                    onMouseEnter={() => onHoverEmployee(member.id)}
                    onMouseLeave={() => onHoverEmployee('')}
                    onDragStart={() => {
                      if (!canDragMembers) return;
                      onMemberDragStart(member.id);
                    }}
                    onDragEnd={onMemberDragEnd}
                  >
                    <span className="bench-member-head">
                      <strong>{benchName(member.fullName)}</strong>
                      <span className="bench-member-load-wrap">
                        <span className="bench-member-load">{`${member.annualLoadPercent}%`}</span>
                        {isSelected ? (
                          <span className="bench-member-selected" aria-hidden="true">
                            <Icon name="check" size={14} />
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <span className="bench-member-meta">
                      <span className="timeline-role-chip">
                        {member.roleName}
                      </span>
                      {member.grade ? (
                        <span className="timeline-role-chip">
                          {member.grade}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
              </div>
            </section>
          );
        })
      )}
    </aside>
  );
}