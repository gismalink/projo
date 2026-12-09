import { PeriodControl } from './PeriodControl';
import type { ProjectShare } from './project-load';
import { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent, ReactNode, memo, useEffect, useRef, useState } from 'react';
import { ProjectDetail, ProjectTimelineRow } from '../../api/client';
import { AUTOSAVE_DEBOUNCE_MS } from '../../constants/app.constants';
import { Icon } from '../Icon';

function TooltipAnchor({ text, children, className }: { text: string; children: ReactNode; className?: string }) {
  return (
    <span className={className ? `timeline-inline-tooltip-anchor ${className}` : 'timeline-inline-tooltip-anchor'}>
      {children}
      <span className="timeline-inline-tooltip" role="tooltip">
        {text}
      </span>
    </span>
  );
}

type ProjectTimelineItemProps = {
  t: Record<string, string>;
  row: ProjectTimelineRow;
  editable: boolean;
  periodState: 'idle' | 'dragging' | 'saving';
  shares: ProjectShare[];
  dateFormatter: Intl.DateTimeFormat;
  rowIndex: number;
  rowCount: number;
  isExpanded: boolean;
  isDimmed?: boolean;
  detail?: ProjectDetail;
  style: { left: string; width: string };
  dragStepDays: 1 | 7 | 30;
  dayStep: string;
  calendarSegments: Array<{ key: string; left: string; width: string; kind: 'weekend' | 'holiday' }>;
  monthBoundaryPercents: number[];
  todayPosition: string | null;
  projectFact: { style: { left: string; width: string }; startIso: string; endIso: string } | null;
  projectErrors?: Array<{ key: string; message: string }>;
  displayTooltipMode: 'move' | 'resize-start' | 'resize-end';
  tooltipMode: 'move' | 'resize-start' | 'resize-end' | null;
  displayTooltipText: string;
  formatTimelineDate: (value: string) => string;
  formatPlannedCost: (amount: number, currency: string) => string;
  teamTemplates: Array<{ id: string; name: string }>;
  isDropTarget: boolean;
  onRowDragOver: (event: ReactDragEvent<HTMLDivElement>, rowId: string) => void;
  onRowDragLeave: (event: ReactDragEvent<HTMLDivElement>, rowId: string) => void;
  onRowDrop: (event: ReactDragEvent<HTMLDivElement>, rowId: string) => void;
  onMoveProject: (projectId: string, direction: 'up' | 'down') => void;
  onToggleProject: (event: ReactMouseEvent, projectId: string) => void;
  onAutoSaveProjectMeta: (
    projectId: string,
    payload: { code: string; name: string; startDate: string; endDate: string; teamTemplateId?: string | null },
  ) => Promise<void>;
  onCopyProject: (projectId: string) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onOpenAssignmentModal: (projectId: string, employeeId?: string) => void;
  onPlanBarHover: (event: ReactMouseEvent<HTMLElement>, row: ProjectTimelineRow) => void;
  onClearPlanBarHover: (row: ProjectTimelineRow) => void;
  onFitPlan?: (side: 'left' | 'right' | 'both') => void;
  onBeginPlanDrag: (
    event: ReactMouseEvent,
    row: ProjectTimelineRow,
    mode: 'move' | 'resize-start' | 'resize-end',
  ) => void;
  children?: ReactNode;
};

const ProjectShares = memo(function ProjectShares({
  shares, dateFormatter, label, start, end,
}: Pick<ProjectTimelineItemProps, 'shares' | 'dateFormatter'> & { label: string; start: string; end: string }) {
  const from = Date.parse(start.slice(0, 10));
  const to = Date.parse(end.slice(0, 10));
  return (
    <>
      {shares.map(period => {
        const { percent, left, width } = period;
        if (!percent && (period.end < from || period.start > to)) return null;
        const range = period.start === period.end ? dateFormatter.format(period.start)
          : dateFormatter.format(period.start) + ' – ' + dateFormatter.format(period.end);
        const value = percent === null ? '—' : percent > 0 && percent < 0.1 ? '<0.1%' : Number(percent.toFixed(1)) + '%';
        const tooltip = label + ' · ' + range + ' · ' + value;
        return (
          <span
            key={period.start}
            className="project-share"
            style={{ left, width }}
            data-tooltip={tooltip}
            aria-label={tooltip}
          >
            <span className="project-share-fill" style={{ height: (percent ?? 0) + '%' }} />
            <span className="project-share-value">{value}</span>
          </span>
        );
      })}
    </>
  );
});

export function ProjectTimelineItem(props: ProjectTimelineItemProps) {
  const {
    t,
    row,
    rowIndex,
    rowCount,
    isExpanded,
    isDimmed,
    detail,
    style,
    dragStepDays,
    dayStep,
    calendarSegments,
    monthBoundaryPercents,
    todayPosition,
    projectFact,
    projectErrors,
    displayTooltipMode,
    tooltipMode,
    displayTooltipText,
    formatTimelineDate,
    formatPlannedCost,
    teamTemplates,
    isDropTarget,
    onRowDragOver,
    onRowDragLeave,
    onRowDrop,
    onMoveProject,
    onToggleProject,
    onAutoSaveProjectMeta,
    onCopyProject,
    onDeleteProject,
    onOpenAssignmentModal,
    onPlanBarHover,
    onClearPlanBarHover,
    onBeginPlanDrag,
    onFitPlan,
    children,
  } = props;

  const hours = detail?.hours ?? detail?.costSummary;

  function costLabel(field: 'totalPlannedCost' | 'totalActualCost' | 'totalLostCost') {
    const summary = detail?.costSummary;
    if (!summary) return '—';
    if (summary.currency && summary[field] != null) return formatPlannedCost(Number(summary[field]), summary.currency);
    return summary.byCurrency?.map(row => formatPlannedCost(row[field], row.currency)).join(' + ') || '—';
  }

  const [isProjectEditOpen, setIsProjectEditOpen] = useState(false);
  const [draftCode, setDraftCode] = useState(row.code);
  const [draftName, setDraftName] = useState(row.name);
  const [draftStartDate, setDraftStartDate] = useState(row.startDate.slice(0, 10));
  const [draftEndDate, setDraftEndDate] = useState(row.endDate.slice(0, 10));
  const [draftTeamTemplateId, setDraftTeamTemplateId] = useState(detail?.teamTemplate?.id ?? '');
  const editPopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftCode(row.code);
    setDraftName(row.name);
    setDraftStartDate(row.startDate.slice(0, 10));
    setDraftEndDate(row.endDate.slice(0, 10));
    setDraftTeamTemplateId(detail?.teamTemplate?.id ?? '');
  }, [detail?.teamTemplate?.id, row.code, row.endDate, row.name, row.startDate]);

  useEffect(() => {
    if (!isProjectEditOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const root = editPopoverRef.current;
      if (!root) return;
      if (root.contains(event.target as Node)) return;
      setIsProjectEditOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isProjectEditOpen]);

  useEffect(() => {
    if (!isProjectEditOpen) return;

    const nextCode = draftCode.trim();
    const nextName = draftName.trim();
    if (!nextCode || !nextName || !draftStartDate || !draftEndDate) return;

    if (new Date(draftStartDate) > new Date(draftEndDate)) return;

    const baselineCode = row.code.trim();
    const baselineName = row.name.trim();
    const baselineStart = row.startDate.slice(0, 10);
    const baselineEnd = row.endDate.slice(0, 10);
    const baselineTeamTemplateId = detail?.teamTemplate?.id ?? '';
    const unchanged =
      nextCode === baselineCode &&
      nextName === baselineName &&
      draftStartDate === baselineStart &&
      draftEndDate === baselineEnd &&
      draftTeamTemplateId === baselineTeamTemplateId;

    if (unchanged) return;

    const timer = window.setTimeout(() => {
      void onAutoSaveProjectMeta(row.id, {
        code: nextCode,
        name: nextName,
        startDate: new Date(draftStartDate).toISOString(),
        endDate: new Date(draftEndDate).toISOString(),
        teamTemplateId: draftTeamTemplateId || null,
      });
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [detail?.teamTemplate?.id, draftCode, draftEndDate, draftName, draftStartDate, draftTeamTemplateId, isProjectEditOpen, onAutoSaveProjectMeta, row.code, row.endDate, row.id, row.name, row.startDate]);

  const editProjectTooltip = `${t.editProjectMeta}: ${row.code}`;
  const copyProjectTooltip = `${t.copyTimelineProject}: ${row.code}`;

  const handleRowBackgroundClick = (event: ReactMouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    if (target.closest('.project-track')) return;
    if (target.closest('button, input, select, textarea, a')) return;
    if (target.closest('.project-edit-popover')) return;

    onToggleProject(event, row.id);
  };

  return (
    <div
      className={(() => {
        const classes = ['timeline-project-item'];
        if (isExpanded) classes.push('selected');
        if (isDropTarget) classes.push('drop-target');
        if (isDimmed) classes.push('dimmed');
        return classes.join(' ');
      })()}
      onDragOver={(event) => onRowDragOver(event, row.id)}
      onDragLeave={(event) => onRowDragLeave(event, row.id)}
      onDrop={(event) => onRowDrop(event, row.id)}
    >
      <div className="timeline-row" onClick={handleRowBackgroundClick}>
        <div className="timeline-meta">
          <div className="timeline-meta-main">
            <div className="timeline-meta-topline">
              <div className="timeline-meta-controls">
                <TooltipAnchor text={t.moveUp}>
                  <button
                    type="button"
                    className="timeline-row-toggle"
                    onClick={() => onMoveProject(row.id, 'up')}
                    disabled={rowIndex === 0}
                    aria-label={t.moveProjectUp}
                  >
                    <Icon name="arrow-up" />
                  </button>
                </TooltipAnchor>
                <TooltipAnchor text={t.moveDown}>
                  <button
                    type="button"
                    className="timeline-row-toggle"
                    onClick={() => onMoveProject(row.id, 'down')}
                    disabled={rowIndex === rowCount - 1}
                    aria-label={t.moveProjectDown}
                  >
                    <Icon name="arrow-down" />
                  </button>
                </TooltipAnchor>
                <strong title={`${row.code} · ${row.name}`}>
                  {row.code} · {row.name}
                </strong>
                {detail?.teamTemplate?.name ? <span className="timeline-template-chip">{detail.teamTemplate.name}</span> : null}
              </div>

              <div className="timeline-meta-trailing">
                {projectErrors && projectErrors.length > 0 ? (
                  <div className="timeline-error-inline-list">
                    {projectErrors.map((item) => (
                      <span key={item.key} className="timeline-error-chip" aria-label={item.message}>
                        <Icon name="alert" size={12} />
                        <span className="timeline-inline-tooltip" role="tooltip">
                          {item.message}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="timeline-meta-actions" ref={editPopoverRef}>
                  <TooltipAnchor text={editProjectTooltip}>
                    <button
                      type="button"
                      className="timeline-meta-icon-btn"
                      onClick={() => setIsProjectEditOpen((prev) => !prev)}
                      aria-label={editProjectTooltip}
                    >
                      <Icon name="edit" />
                    </button>
                  </TooltipAnchor>
                  <TooltipAnchor text={copyProjectTooltip}>
                    <button
                      type="button"
                      className="timeline-meta-icon-btn"
                      onClick={() => {
                        void onCopyProject(row.id);
                      }}
                      aria-label={copyProjectTooltip}
                    >
                      <Icon name="copy" />
                    </button>
                  </TooltipAnchor>
                  {isProjectEditOpen ? (
                    <div className="project-edit-popover">
                      <div className="project-edit-row">
                        <input aria-label={t.code} value={draftCode} onChange={(event) => setDraftCode(event.target.value)} />
                        <input aria-label={t.name} value={draftName} onChange={(event) => setDraftName(event.target.value)} />
                        <input aria-label={t.start} type="date" value={draftStartDate} onChange={(event) => setDraftStartDate(event.target.value)} />
                        <input aria-label={t.end} type="date" value={draftEndDate} onChange={(event) => setDraftEndDate(event.target.value)} />
                        <select
                          aria-label={t.teamTemplate}
                          value={draftTeamTemplateId}
                          onChange={(event) => setDraftTeamTemplateId(event.target.value)}
                        >
                          <option value="">{t.noTeamTemplate}</option>
                          {teamTemplates.map((template) => (
                            <option key={template.id} value={template.id}>
                              {template.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="project-edit-actions">
                        <button
                          type="button"
                          className="project-edit-delete-btn"
                          onClick={() => {
                            if (!window.confirm(`${t.deleteTimelineProject} «${row.name}»?`)) return;
                            void onDeleteProject(row.id);
                            setIsProjectEditOpen(false);
                          }}
                        >
                          <Icon name="trash" size={14} />
                          <span>{t.deleteTimelineProject}</span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                  <TooltipAnchor text={t.assignEmployee}>
                    <button
                      type="button"
                      className="timeline-meta-icon-btn"
                      onClick={() => onOpenAssignmentModal(row.id)}
                      aria-label={t.assignEmployee}
                    >
                      <Icon name="user-plus" />
                    </button>
                  </TooltipAnchor>
                </div>
              </div>
            </div>

            <div className="timeline-kpi-row">
              <span className="timeline-kpi-item">
                <Icon name="users" size={13} />
                <span className="timeline-kpi-value">{row.assignmentsCount}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.assignmentsWord}</span>
              </span>
              <span className="timeline-kpi-item">
                <Icon name="clock" size={13} />
                <span className="timeline-kpi-value">{hours?.totalPlannedHours.toFixed(1) ?? '—'}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.plannedHoursLabel}</span>
              </span>
              <span className="timeline-kpi-item">
                <Icon name="check" size={13} />
                <span className="timeline-kpi-value">{hours?.totalActualHours.toFixed(1) ?? '—'}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.factHoursShort}</span>
              </span>
              <span className="timeline-kpi-item">
                <Icon name="x" size={13} />
                <span className="timeline-kpi-value">{hours?.totalLostHours.toFixed(1) ?? '—'}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.lostHoursShort}</span>
              </span>
              <span className="timeline-kpi-item">
                <Icon name="coins" size={13} />
                <span className="timeline-kpi-value">{costLabel('totalPlannedCost')}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.plannedCostLabel}</span>
              </span>
              <span className="timeline-kpi-item">
                <Icon name="check" size={13} />
                <span className="timeline-kpi-value">{costLabel('totalActualCost')}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.factCostLabel}</span>
              </span>
              <span className="timeline-kpi-item">
                <Icon name="alert" size={13} />
                <span className="timeline-kpi-value">{costLabel('totalLostCost')}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.lostCostLabel}</span>
              </span>
              <span className="timeline-kpi-item">
                <Icon name="calendar" size={13} />
                <span className="timeline-kpi-value">{detail?.costSummary?.missingRateDays ?? '—'}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.missingRateDaysLabel}</span>
              </span>
              <span className="timeline-kpi-item">
                <Icon name="clock" size={13} />
                <span className="timeline-kpi-value">{detail?.costSummary?.missingRateHours.toFixed(1) ?? '—'}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.missingRateHoursLabel}</span>
              </span>
              <span className="timeline-kpi-item">
                <Icon name="calendar" size={13} />
                <span className="timeline-kpi-value">{formatTimelineDate(row.startDate)}–{formatTimelineDate(row.endDate)}</span>
                <span className="timeline-inline-tooltip" role="tooltip">{t.start} {t.fromTo} {t.end}</span>
              </span>
            </div>
          </div>
        </div>
        <div className={`track project-track step-${dragStepDays}`}>
          {calendarSegments.map((segment) => (
            <span
              key={`${row.id}-project-segment-${segment.key}`}
              className={`calendar-day-segment ${segment.kind === 'holiday' ? 'holiday' : 'weekend'}`}
              style={{ left: segment.left, width: segment.width }}
            />
          ))}
          <span className="track-day-grid" style={{ ['--day-step' as string]: dayStep }} />
          {projectFact ? (
            <span
              className="timeline-inline-tooltip-anchor project-fact-tooltip-anchor"
              style={projectFact.style}
              onDoubleClick={() => onFitPlan?.('both')}
            >
              <span className="project-fact-bar" style={{ left: '0', width: '100%' }} />
              <span className="timeline-inline-tooltip" role="tooltip">
                {t.assignmentSpanLabel}: {formatTimelineDate(projectFact.startIso)} {t.fromTo} {formatTimelineDate(projectFact.endIso)}
              </span>
            </span>
          ) : null}
          {dragStepDays === 30 ? (
            <span className="project-month-grid" aria-hidden>
              {monthBoundaryPercents.map((leftPercent, index) => (
                <span
                  key={`${row.id}-month-boundary-${index}`}
                  className="project-month-grid-line"
                  style={{ left: `${leftPercent.toFixed(6)}%` }}
                />
              ))}
            </span>
          ) : null}
          {todayPosition ? <span className="current-day-line" style={{ left: todayPosition }} /> : null}
          <div className="project-plan-bar" style={style} />
          <ProjectShares
            shares={props.shares}
            start={row.startDate}
            end={row.endDate}
            dateFormatter={props.dateFormatter}
            label={t.projectLoadShare}
          />
          {props.editable && (
            <PeriodControl
              kind="project"
              style={style}
              state={props.periodState}
              tooltipMode={displayTooltipMode}
              tooltipVisible={!!tooltipMode}
              tooltipText={displayTooltipText}
              onHover={event => onPlanBarHover(event, row)}
              onLeave={() => onClearPlanBarHover(row)}
              onDrag={(event, mode) => onBeginPlanDrag(event, row, mode)}
              onFit={onFitPlan}
            />
          )}
        </div>
      </div>

      {children}
    </div>
  );
}