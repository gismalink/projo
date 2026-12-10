import type { CSSProperties, MouseEvent } from 'react';

type Mode = 'move' | 'resize-start' | 'resize-end';
type Props = {
  kind: 'assignment' | 'project';
  style: CSSProperties;
  state: 'idle' | 'dragging' | 'saving';
  tooltipMode: Mode;
  tooltipVisible: boolean;
  tooltipText: string;
  onHover: (event: MouseEvent<HTMLElement>) => void;
  onLeave: () => void;
  onDrag: (event: MouseEvent, mode: Mode) => void;
  onFit?: (side: 'left' | 'right' | 'both') => void;
};

export function PeriodControl(props: Props) {
  const { kind, style, state, tooltipMode, tooltipVisible, tooltipText, onHover, onLeave, onDrag, onFit } = props;
  const position = tooltipMode === 'resize-start' ? 'edge-left' : tooltipMode === 'resize-end' ? 'edge-right' : 'center';
  return (
    <span
      className={`period-control ${kind}-period`}
      data-state={state}
      style={style}
      onMouseMove={onHover}
      onMouseLeave={onLeave}
    >
      <span className={`project-plan-tooltip ${position}${tooltipVisible ? ' visible' : ''}`} aria-hidden={!tooltipVisible}>
        {tooltipText}
      </span>
      {(['left', 'center', 'right'] as const).map(side => (
        <span
          key={side}
          className={`period-handle ${kind}-plan-handle ${side}`}
          onDoubleClick={() => onFit?.(side === 'center' ? 'both' : side)}
          onMouseDown={event => {
            if (event.button === 0) onDrag(event, side === 'left' ? 'resize-start' : side === 'right' ? 'resize-end' : 'move');
          }}
        />
      ))}
    </span>
  );
}
