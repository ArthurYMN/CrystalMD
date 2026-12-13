import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type TooltipPlacement = 'top' | 'bottom' | 'right' | 'left';

interface FloatingTooltipProps {
  label: string;
  shortcut?: string;
  placement?: TooltipPlacement;
  className?: string;
  children: React.ReactNode;
}

export const FloatingTooltip: React.FC<FloatingTooltipProps> = ({
  label,
  shortcut,
  placement = 'top',
  className = 'inline-flex',
  children,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; actualPlacement: TooltipPlacement }>({
    top: -9999,
    left: -9999,
    actualPlacement: placement,
  });
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setOpen(true);
  }, []);

  const hideSoon = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setOpen(false), 60);
  }, []);

  const hideNow = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideNow();
    };
    const onScrollOrResize = () => hideNow();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, hideNow]);

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const tip = tooltipRef.current;
    if (!trigger || !tip) return;

    const rect = trigger.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const gap = 8;
    const pad = 8;

    let actual = placement;
    if (placement === 'top' && rect.top - tipRect.height - gap < pad) actual = 'bottom';
    else if (placement === 'bottom' && rect.bottom + tipRect.height + gap > window.innerHeight - pad) actual = 'top';
    else if (placement === 'right' && rect.right + tipRect.width + gap > window.innerWidth - pad) actual = 'left';
    else if (placement === 'left' && rect.left - tipRect.width - gap < pad) actual = 'right';

    let top = 0;
    let left = 0;
    if (actual === 'top') {
      top = rect.top - tipRect.height - gap;
      left = rect.left + rect.width / 2 - tipRect.width / 2;
    } else if (actual === 'bottom') {
      top = rect.bottom + gap;
      left = rect.left + rect.width / 2 - tipRect.width / 2;
    } else if (actual === 'right') {
      top = rect.top + rect.height / 2 - tipRect.height / 2;
      left = rect.right + gap;
    } else {
      top = rect.top + rect.height / 2 - tipRect.height / 2;
      left = rect.left - tipRect.width - gap;
    }

    left = Math.max(pad, Math.min(window.innerWidth - tipRect.width - pad, left));
    top = Math.max(pad, Math.min(window.innerHeight - tipRect.height - pad, top));

    setCoords({ top, left, actualPlacement: actual });
  }, [open, placement, label, shortcut]);

  return (
    <>
      <span
        ref={triggerRef}
        className={className}
        onMouseEnter={show}
        onMouseLeave={hideSoon}
        onFocus={show}
        onBlur={(e) => {
          if (!triggerRef.current?.contains(e.relatedTarget as Node | null)) {
            hideNow();
          }
        }}
        onClick={hideNow}
      >
        {children}
      </span>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            data-placement={coords.actualPlacement}
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
            className="crystal-portal-tooltip pointer-events-none fixed z-[9999] flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-medium shadow-xl"
          >
            <span>{label}</span>
            {shortcut && (
              <kbd className="crystal-portal-kbd rounded px-1.5 py-0.5 font-mono text-[10px] leading-none">
                {shortcut}
              </kbd>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
