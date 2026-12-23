import React from 'react';

interface ResizeHandleProps {
  onResizeDelta: (deltaX: number) => void;
  onResizeStateChange?: (resizing: boolean) => void;
  label?: string;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  onResizeDelta,
  onResizeStateChange,
  label = '拖拽调整栏宽',
}) => {
  function handleMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    let lastX = e.clientX;
    onResizeStateChange?.(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - lastX;
      if (dx !== 0) {
        lastX = ev.clientX;
        onResizeDelta(dx);
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      onResizeStateChange?.(false);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      onMouseDown={handleMouseDown}
      className="group relative z-20 w-0 shrink-0 cursor-col-resize select-none self-stretch"
    >
      <div className="absolute inset-y-0 -left-[5px] flex w-[10px] items-center justify-center">
        <div className="h-full w-[2px] bg-transparent transition-colors group-hover:bg-blue-500/70 group-active:bg-blue-600" />
      </div>
    </div>
  );
};
