import type { ReactNode } from 'react';
import { Icon } from './Icon';

type YearSwitcherProps = {
  year: number;
  onChange: (year: number) => void;
  t: Record<string, string>;
  min?: number;
  max?: number;
  children?: ReactNode;
};

export function YearSwitcher({ year, onChange, t, min, max, children }: YearSwitcherProps) {
  return (
    <div className="year-switcher">
      {children}
      <button
        type="button"
        className="timeline-toolbar-icon-btn"
        onClick={() => onChange(year - 1)}
        disabled={min !== undefined && year <= min}
        aria-label={t.prev}
        data-tooltip={t.prev}
      >
        <Icon name="chevron-left" />
      </button>
      <strong>{year}</strong>
      <button
        type="button"
        className="timeline-toolbar-icon-btn"
        onClick={() => onChange(year + 1)}
        disabled={max !== undefined && year >= max}
        aria-label={t.next}
        data-tooltip={t.next}
      >
        <Icon name="chevron-right" />
      </button>
    </div>
  );
}
