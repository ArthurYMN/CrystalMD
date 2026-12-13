import React, { useState } from 'react';
import { FloatingTooltip, type TooltipPlacement } from './FloatingTooltip.js';

export function KnowledgeTreeCollapseIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 7.5a2 2 0 0 1 2-2h4.2l1.8 2h8a2 2 0 0 1 2 2V11" />
      <path
        d="M3.5 18.5 5.4 11a1.5 1.5 0 0 1 1.45-1.15h12.9a1.25 1.25 0 0 1 1.22 1.52l-1.35 5.98a1.5 1.5 0 0 1-1.46 1.15H3.5Z"
        fill="currentColor"
        fillOpacity={0.1}
      />
      <path d="M14.5 14.2H9.5" />
      <path d="m11.6 12.1-2.1 2.1 2.1 2.1" />
    </svg>
  );
}

export function KnowledgeTreeExpandIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M3 7a2 2 0 0 1 2-2h3.6l1.7 2H14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"
        fill="currentColor"
        fillOpacity={0.1}
      />
      <path d="M16.5 12.5h5" />
      <path d="m19 10 2.5 2.5L19 15" />
    </svg>
  );
}

export function OutlineCollapseIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4.5 5.5v13" />
      <path d="m10 8.5-3.2 3.5L10 15.5" />
      <path d="M13 7.5h7.5" />
      <path d="M15 12h5.5" />
      <path d="M17 16.5h3.5" />
    </svg>
  );
}

export function OutlineExpandIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="4.5" cy="7.5" r="1.2" fill="currentColor" stroke="none" />
      <path d="M7.5 7.5h6.5" />
      <circle cx="6.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <path d="M9.5 12h5.5" />
      <circle cx="8.5" cy="16.5" r="1.2" fill="currentColor" stroke="none" />
      <path d="M11.5 16.5H15" />
      <path d="m17.5 8.5 3.3 3.5-3.3 3.5" />
    </svg>
  );
}

interface PanelToggleIconButtonProps {
  expanded: boolean;
  initialPulse?: boolean;
  onToggle: () => void;
  expandLabel: string;
  collapseLabel: string;
  shortcut?: string;
  expandIcon: React.ReactNode;
  collapseIcon: React.ReactNode;
  tooltipPlacement?: TooltipPlacement;
  className?: string;
}

export const PanelToggleIconButton: React.FC<PanelToggleIconButtonProps> = ({
  expanded,
  initialPulse = false,
  onToggle,
  expandLabel,
  collapseLabel,
  shortcut,
  expandIcon,
  collapseIcon,
  tooltipPlacement,
  className = 'ml-auto shrink-0',
}) => {
  const [pulseTick, setPulseTick] = useState(initialPulse ? 1 : 0);
  const label = expanded ? collapseLabel : expandLabel;
  const placement = tooltipPlacement ?? (expanded ? 'bottom' : 'right');

  return (
    <FloatingTooltip label={label} shortcut={shortcut} placement={placement} className={className}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={expanded}
        data-collapsed={expanded ? 'false' : 'true'}
        onClick={() => {
          setPulseTick((t) => t + 1);
          onToggle();
        }}
        className="lj-panel-toggle-neutral relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400/50 active:scale-95"
      >
        {pulseTick > 0 && (
          <span
            key={pulseTick}
            aria-hidden="true"
            className="lj-toggle-beacon-neutral pointer-events-none absolute inset-0 rounded-lg"
          />
        )}
        <span
          aria-hidden="true"
          className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ease-out ${
            expanded
              ? 'scale-100 translate-x-0 opacity-100'
              : 'pointer-events-none scale-75 -translate-x-1 opacity-0'
          }`}
        >
          {collapseIcon}
        </span>
        <span
          aria-hidden="true"
          className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ease-out ${
            !expanded
              ? 'scale-100 translate-x-0 opacity-100'
              : 'pointer-events-none scale-75 translate-x-1 opacity-0'
          }`}
        >
          {expandIcon}
        </span>
      </button>
    </FloatingTooltip>
  );
};
