import { TimelineHistory } from './TimelineHistory';
import { Icon } from '../Icon';
import { YearSwitcher } from '../YearSwitcher';

type TimelineToolbarProps = {
  historyToken: string | null;
  dragging: boolean;
  t: Record<string, string>;
  selectedYear: number;
  columns: boolean;
  onSelectEditor: (columns: boolean) => void;
  dragStepDays: 1 | 7 | 30;
  onOpenProjectModal: () => void;
  onYearChange: (nextYear: number) => Promise<void>;
  onDragStepDaysChange: (next: 1 | 7 | 30) => void;
  canSeedDemoWorkspace: boolean;
  onSeedDemoWorkspace: () => Promise<void>;
};

export function TimelineToolbar(props: TimelineToolbarProps) {
  const {
    t,
    selectedYear,
    columns,
    onSelectEditor,
    dragStepDays,
    onOpenProjectModal,
    onYearChange,
    onDragStepDaysChange,
    canSeedDemoWorkspace,
    onSeedDemoWorkspace,
  } = props;

  return (
    <div className="timeline-toolbar">
      <div className="timeline-toolbar-title-group">
        <div className="timeline-step-switch" role="group" aria-label={t.timelineStep}>
          <button
            type="button"
            className={dragStepDays === 1 ? 'tab active' : 'tab'}
            onClick={() => onDragStepDaysChange(1)}
          >
            {t.stepDay}
          </button>
          <button
            type="button"
            className={dragStepDays === 7 ? 'tab active' : 'tab'}
            onClick={() => onDragStepDaysChange(7)}
          >
            {t.stepWeek}
          </button>
          <button
            type="button"
            className={dragStepDays === 30 ? 'tab active' : 'tab'}
            onClick={() => onDragStepDaysChange(30)}
          >
            {t.stepMonth}
          </button>
        </div>
        <div className="timeline-step-switch load-editor-switch" role="group" aria-label={t.loadEditor}>
          <button type="button" className={columns ? 'tab' : 'tab active'} aria-pressed={!columns}
            aria-label={t.interpolatedControls} data-tooltip={t.interpolatedControls} onClick={() => onSelectEditor(false)}>
            <svg width="26" height="16" viewBox="0 0 26 16" aria-hidden="true">
              <path d="M3 11 13 4 23 9" fill="none" stroke="currentColor" strokeWidth="1.7" />
              <g fill="currentColor"><circle cx="3" cy="11" r="2.3" /><circle cx="13" cy="4" r="2.3" /><circle cx="23" cy="9" r="2.3" /></g>
            </svg>
          </button>
          <span data-tooltip={dragStepDays === 1 ? t.columnsUnavailable : t.columnControls}>
            <button type="button" className={columns ? 'tab active' : 'tab'} aria-pressed={columns}
              aria-label={t.columnControls} disabled={dragStepDays === 1} onClick={() => onSelectEditor(true)}>
              <svg width="26" height="16" viewBox="0 0 26 16" fill="currentColor" aria-hidden="true">
                <rect x="1" y="6" width="7" height="9" rx="1" /><rect x="10" y="1" width="7" height="14" rx="1" /><rect x="19" y="9" width="6" height="6" rx="1" />
              </svg>
            </button>
          </span>
        </div>
        {props.historyToken && <TimelineHistory key={props.historyToken} token={props.historyToken} t={t} dragging={props.dragging} />}
      </div>
      <YearSwitcher year={selectedYear} onChange={onYearChange} t={t}>
        {canSeedDemoWorkspace ? (
          <button
            type="button"
            className="timeline-toolbar-icon-btn"
            onClick={() => {
              void onSeedDemoWorkspace();
            }}
            aria-label={t.createDemoProject}
            data-tooltip={t.createDemoProject}
          >
            <Icon name="copy" />
          </button>
        ) : null}
        <button
          type="button"
          className="timeline-toolbar-icon-btn"
          onClick={onOpenProjectModal}
          aria-label={t.createProject}
          data-tooltip={t.createProject}
        >
          <Icon name="plus" />
        </button>
      </YearSwitcher>
    </div>
  );
}