import type { CSSProperties, Ref } from 'react';
import { Icon } from '../Icon';

function benchName(fullName: string) {
  const [surname, name] = fullName.trim().split(/\s+/);
  return name ? name[0].toUpperCase() + '.' + surname : surname;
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
  benchRef: Ref<HTMLElement>;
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

  return (
    <aside ref={props.benchRef} className="bench-column" onScroll={event => props.onScroll(event.currentTarget.scrollTop)}>
      <div className="bench-header-row">
        <div className="bench-header">{t.bench}</div>
      </div>
      {benchGroups.length === 0 ? (
        <p className="muted">—</p>
      ) : (
        benchGroups.map((group) => {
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