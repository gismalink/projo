import {
  DEFAULT_FALLBACK_COLOR_HEX,
  DEFAULT_MUTED_BORDER_COLOR_HEX,
  DEFAULT_SURFACE_COLOR_HEX,
} from '../../constants/app.constants';
import { Icon } from '../Icon';

export type TeamFilterTag = {
  id: string;
  name: string;
  count: number;
  colorHex?: string | null;
  shortName?: string | null;
};

type Props = {
  t: Record<string, string>;
  departments: TeamFilterTag[];
  roles: TeamFilterTag[];
  department: string | null;
  selectedRoles: string[];
  selectDepartment: (id: string | null) => void;
  toggleRole: (id: string) => void;
  clear: () => void;
};

function Tag({
  tag,
  active,
  isRole,
  onClick,
}: {
  tag: TeamFilterTag;
  active: boolean;
  isRole?: boolean;
  onClick: () => void;
}) {
  const color = tag.colorHex || (isRole ? DEFAULT_FALLBACK_COLOR_HEX : DEFAULT_MUTED_BORDER_COLOR_HEX);
  const text = isRole
    ? (tag.shortName ?? tag.name)
    : tag.name.length > 10
      ? tag.name.slice(0, 8) + '…'
      : tag.name;
  const fullLabel = `${tag.name} (${tag.count})`;
  return (
    <button
      type="button"
      className={active ? 'role-tag active' : 'role-tag'}
      aria-pressed={active}
      style={{
        borderColor: color,
        background: active ? color : DEFAULT_SURFACE_COLOR_HEX,
        color: active ? DEFAULT_SURFACE_COLOR_HEX : tag.colorHex || DEFAULT_FALLBACK_COLOR_HEX,
      }}
      onClick={onClick}
      title={fullLabel}
      aria-label={fullLabel}
    >
      {isRole && <span className="dot" style={{ background: active ? DEFAULT_SURFACE_COLOR_HEX : color }} />}
      {text} ({tag.count})
    </button>
  );
}

export function TeamFilterTags({
  t,
  departments,
  roles,
  department,
  selectedRoles,
  selectDepartment,
  toggleRole,
  clear,
}: Props) {
  return (
    <>
      <div className="department-filter-row">
        <div className="role-filter-panel" role="group" aria-label={t.selectDepartment}>
          <button
            type="button"
            className={department === null ? 'role-tag active' : 'role-tag'}
            aria-pressed={department === null}
            onClick={() => selectDepartment(null)}
            title={`${t.department}: ${t.clearFilter}`}
            aria-label={`${t.department}: ${t.clearFilter}`}
          >
            <Icon name="building" />
          </button>
          {departments.map((tag) => (
            <Tag
              key={tag.id}
              tag={tag}
              active={department === tag.id}
              onClick={() => selectDepartment(tag.id)}
            />
          ))}
        </div>
      </div>
      <div className="role-filter-panel" role="group" aria-label={t.selectRole}>
        {roles.map((tag) => (
          <Tag
            key={tag.id}
            tag={tag}
            isRole
            active={selectedRoles.includes(tag.id)}
            onClick={() => toggleRole(tag.id)}
          />
        ))}
        {(department !== null || selectedRoles.length > 0) && (
          <button
            type="button"
            className="create-role-icon-btn team-icon-btn"
            aria-label={t.clearFilter}
            data-tooltip={t.clearFilter}
            onClick={clear}
          >
            <Icon name="refresh" />
          </button>
        )}
      </div>
    </>
  );
}
