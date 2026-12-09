import { type CSSProperties, useMemo, useRef, useState } from 'react';
import { clampPercent } from '@projo/shared';
import type { AssignmentItem, AssignmentLoadChange } from '../../api/client';
import { changeColumn, draggedPercent, loadColumns, newColumnValue, type LoadColumn } from './load-columns';
import { yearRangeStyle } from './year-range';

type Props = {
  source: AssignmentItem;
  projectStart: string;
  projectEnd: string;
  year: number;
  step: 7 | 30;
  color: string;
  editable: boolean;
  formatDate: (date: Date) => string;
  save: (change: AssignmentLoadChange) => Promise<boolean>;
};

export function AssignmentColumns({
  source,
  projectStart,
  projectEnd,
  year,
  step,
  color,
  editable,
  formatDate,
  save,
}: Props) {
  const columns = useMemo(
    () => loadColumns(source, year, step, projectStart, projectEnd),
    [source, year, step, projectStart, projectEnd],
  );
  const drag = useRef<{ id: number; y: number; start: number } | null>(null);
  const [preview, setPreview] = useState<{ start: number; value: number } | null>(null);
  const [saving, setSaving] = useState(false);

  async function commit(column: LoadColumn, value: number) {
    if (!editable || saving || value === column.value) {
      setPreview(null);
      return;
    }
    setPreview({ start: column.start, value });
    setSaving(true);
    try {
      await save(changeColumn(source, column, value));
    } finally {
      setSaving(false);
      setPreview(null);
    }
  }

  return (
    <div className="assignment-columns" data-step={step} style={{ color }}>
      {columns.map((column, index) => {
        const { start, end } = column;
        const value = preview?.start === start ? preview.value : column.value;
        const range = formatDate(new Date(start)) + (end !== start ? ' – ' + formatDate(new Date(end)) : '');
        const style = yearRangeStyle(year, new Date(start).toISOString(), new Date(end).toISOString());
        if (!column.value && preview?.start !== start) {
          if (!editable) return null;
          const initial = newColumnValue(columns, index);
          const label = '+ ' + range + ' · ' + initial + '%';
          return (
            <button
              type="button"
              key={start}
              className="assignment-column-add"
              style={style}
              aria-label={label}
              data-tooltip={label}
              disabled={saving}
              onClick={() => void commit(column, initial)}
            >
              <span aria-hidden>+</span>
            </button>
          );
        }
        return (
          <div
            key={start}
            className="assignment-column"
            style={style}
            data-active={preview?.start === start}
            role="slider"
            aria-orientation="vertical"
            aria-label={range}
            aria-valuenow={value}
            aria-valuetext={value + '%'}
            aria-disabled={!editable || saving}
            tabIndex={editable ? 0 : -1}
            data-tooltip={preview ? undefined : range + ' · ' + value + '%'}
            onPointerDown={(event) => {
              if (!editable || saving || drag.current || event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { id: event.pointerId, y: event.clientY, start };
              setPreview({ start, value });
            }}
            onPointerMove={(event) => {
              const active = drag.current;
              if (!active || active.id !== event.pointerId || active.start !== start) return;
              setPreview({
                start,
                value: draggedPercent(column.value, active.y - event.clientY, event.metaKey || event.ctrlKey),
              });
            }}
            onPointerUp={(event) => {
              const active = drag.current;
              if (!active || active.id !== event.pointerId || active.start !== start) return;
              drag.current = null;
              void commit(
                column,
                draggedPercent(column.value, active.y - event.clientY, event.metaKey || event.ctrlKey),
              );
            }}
            onLostPointerCapture={(event) => {
              if (drag.current?.id === event.pointerId) {
                drag.current = null;
                setPreview(null);
              }
            }}
            onKeyDown={(event) => {
              if (!editable || saving || drag.current) return;
              const increment = event.shiftKey ? 10 : 1;
              const keys: Record<string, number> = {
                ArrowUp: value + increment,
                ArrowRight: value + increment,
                ArrowDown: value - increment,
                ArrowLeft: value - increment,
                Home: 0,
                End: 100,
              };
              if (!(event.key in keys)) return;
              event.preventDefault();
              void commit(column, clampPercent(keys[event.key]));
            }}
          >
            <span className="assignment-column-fill" style={{ height: value + '%' }} />
            <span
              className="assignment-column-value"
              style={{ '--load': value + '%' } as CSSProperties}
              aria-hidden
            >
              <svg className="assignment-curve-value-indicator" viewBox="-12 -12 24 24">
                <circle r="11" />
                <text textAnchor="middle" dominantBaseline="middle">
                  {Math.round(value)}
                </text>
              </svg>
            </span>
          </div>
        );
      })}
    </div>
  );
}
