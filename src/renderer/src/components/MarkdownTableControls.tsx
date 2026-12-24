import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  ArrowUp,
  ArrowUpToLine,
  ChevronDown,
  Columns3,
  Copy,
  Eraser,
  MoreHorizontal,
  Plus,
  Rows3,
  Sparkles,
  Table as TableIcon,
  Trash2,
} from 'lucide-react';
import { FloatingTooltip } from './FloatingTooltip.js';
import type { ActiveTableState, TableActionId } from '../utils/markdownTableTools.js';

const GRID_MAX_ROWS = 8;
const GRID_MAX_COLS = 8;

function clampMenuCoords(
  anchorX: number,
  anchorY: number,
  menuWidth: number,
  menuHeight: number,
  margin = 8
): { left: number; top: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  let left = anchorX;
  if (left + menuWidth > vw - margin) {
    left = Math.max(margin, vw - menuWidth - margin);
  }
  if (left < margin) left = margin;

  let top = anchorY;
  if (top + menuHeight > vh - margin) {
    const flippedTop = anchorY - menuHeight;
    top = flippedTop >= margin ? flippedTop : Math.max(margin, vh - menuHeight - margin);
  }
  if (top < margin) top = margin;

  return { left, top };
}

function getRowLabel(state: ActiveTableState): string {
  if (state.rowIndex === -1) return '分隔行';
  if (state.rowIndex === 0 && state.hasHeaderRow) return `表头/${state.rowCount}行`;
  return `第${state.rowIndex + 1}/${state.rowCount}行`;
}

export interface TableGridPickerPopoverProps {
  tableState: ActiveTableState;
  mode: 'wysiwyg' | 'split';
  shortcut?: string;
  onInsertTable: (rows: number, cols: number) => void;
  onTableAction: (action: TableActionId) => void;
}

/**
 * Toolbar "Table" button that opens an interactive 8x8 grid dimension picker popover.
 * When the cursor is already inside a table, quick structural actions appear at the top.
 */
export const TableGridPickerPopover: React.FC<TableGridPickerPopoverProps> = ({
  tableState,
  mode,
  shortcut,
  onInsertTable,
  onTableAction,
}) => {
  const [open, setOpen] = useState(false);
  const [hoverRows, setHoverRows] = useState(3);
  const [hoverCols, setHoverCols] = useState(3);
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const reposition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const panelRect = panelRef.current?.getBoundingClientRect();
    const width = panelRect?.width || 244;
    const height = panelRect?.height || (tableState.inTable ? 340 : 230);
    setCoords(clampMenuCoords(rect.left, rect.bottom + 6, width, height, 8));
  };

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    const raf = requestAnimationFrame(reposition);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tableState.inTable]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setHoverCols((c) => Math.min(GRID_MAX_COLS, c + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setHoverCols((c) => Math.max(1, c - 1));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHoverRows((r) => Math.min(GRID_MAX_ROWS, r + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHoverRows((r) => Math.max(2, r - 1));
      } else if (e.key === 'Enter' && panelRef.current?.contains(document.activeElement)) {
        e.preventDefault();
        onInsertTable(hoverRows, hoverCols);
        setOpen(false);
      }
    };
    const handleScrollOrResize = () => reposition();

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hoverRows, hoverCols]);

  const handleToggle = () => {
    setOpen((prev) => {
      if (!prev) {
        setHoverRows(3);
        setHoverCols(3);
      }
      return !prev;
    });
  };

  const handleQuickAction = (action: TableActionId, enabled: boolean) => {
    if (!enabled) return;
    onTableAction(action);
    setOpen(false);
  };

  return (
    <>
      <FloatingTooltip label="插入或编辑表格" shortcut={shortcut} placement="bottom">
        <button
          ref={triggerRef}
          type="button"
          aria-label="插入或编辑表格"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-pressed={tableState.inTable}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleToggle}
          className={`inline-flex items-center justify-center gap-0.5 rounded px-1.5 py-1.5 transition ${
            tableState.inTable
              ? 'bg-gray-900 text-white'
              : open
                ? 'bg-white text-gray-900 ring-1 ring-gray-300'
                : 'text-gray-700 hover:bg-white hover:text-gray-900'
          }`}
        >
          <TableIcon className="h-3.5 w-3.5" />
          <ChevronDown className="h-2.5 w-2.5 opacity-75" />
        </button>
      </FloatingTooltip>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="插入或编辑表格"
          style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
          className="lj-table-grid-popover"
          onMouseDown={(e) => e.preventDefault()}
        >
          {tableState.inTable && (
            <div className="mb-2 border-b border-gray-200 pb-2 dark:border-zinc-700">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-gray-500">
                <span>当前表格快捷操作</span>
                <span className="font-mono tabular-nums text-[10px]">
                  {getRowLabel(tableState)} · {tableState.colIndex + 1}/{tableState.colCount}列
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {[
                  { id: 'addRowBefore' as const, label: '上插行', icon: <ArrowUpToLine className="h-3.5 w-3.5" />, enabled: tableState.canAddRowBefore },
                  { id: 'addRowAfter' as const, label: '下插行', icon: <ArrowDownToLine className="h-3.5 w-3.5" />, enabled: tableState.canAddRowAfter },
                  { id: 'addColBefore' as const, label: '左插列', icon: <ArrowLeftToLine className="h-3.5 w-3.5" />, enabled: tableState.canAddColBefore },
                  { id: 'addColAfter' as const, label: '右插列', icon: <ArrowRightToLine className="h-3.5 w-3.5" />, enabled: tableState.canAddColAfter },
                  { id: 'deleteTable' as const, label: '删表', icon: <Trash2 className="h-3.5 w-3.5" />, enabled: true, danger: true },
                  { id: 'deleteRow' as const, label: '删行', icon: <Rows3 className="h-3.5 w-3.5" />, enabled: tableState.canDeleteRow, danger: true },
                  { id: 'deleteCol' as const, label: '删列', icon: <Columns3 className="h-3.5 w-3.5" />, enabled: tableState.canDeleteCol, danger: true },
                  { id: 'alignLeft' as const, label: '左对齐', icon: <AlignLeft className="h-3.5 w-3.5" />, enabled: true, active: tableState.columnAlign === 'left' },
                  { id: 'alignCenter' as const, label: '居中', icon: <AlignCenter className="h-3.5 w-3.5" />, enabled: true, active: tableState.columnAlign === 'center' },
                  { id: 'alignRight' as const, label: '右对齐', icon: <AlignRight className="h-3.5 w-3.5" />, enabled: true, active: tableState.columnAlign === 'right' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-disabled={!item.enabled}
                    title={item.label}
                    onClick={() => handleQuickAction(item.id, item.enabled)}
                    className={`lj-table-quick-btn ${
                      item.danger ? 'lj-table-quick-danger' : ''
                    } ${item.active ? 'lj-table-quick-active' : ''}`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
              {mode === 'split' && (
                <button
                  type="button"
                  onClick={() => handleQuickAction('formatTable', true)}
                  className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-100"
                >
                  <Sparkles className="h-3 w-3 text-blue-600" />
                  一键对齐表格竖线
                </button>
              )}
            </div>
          )}

          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="font-medium text-gray-700">插入新表格（含表头）</span>
            <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-blue-700">
              {hoverRows} 行 × {hoverCols} 列
            </span>
          </div>

          <div
            className="grid gap-1"
            style={{ gridTemplateColumns: `repeat(${GRID_MAX_COLS}, minmax(0, 1fr))` }}
            onMouseLeave={() => {
              setHoverRows(3);
              setHoverCols(3);
            }}
          >
            {Array.from({ length: GRID_MAX_ROWS }, (_, rIdx) => {
              const r = rIdx + 1;
              return Array.from({ length: GRID_MAX_COLS }, (_, cIdx) => {
                const c = cIdx + 1;
                const selected = r <= hoverRows && c <= hoverCols;
                const isHeader = r === 1 && selected;
                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    aria-label={`插入 ${r} 行 ${c} 列 表格`}
                    onMouseEnter={() => {
                      setHoverRows(Math.max(2, r));
                      setHoverCols(c);
                    }}
                    onFocus={() => {
                      setHoverRows(Math.max(2, r));
                      setHoverCols(c);
                    }}
                    onClick={() => {
                      onInsertTable(Math.max(2, r), c);
                      setOpen(false);
                    }}
                    className={`lj-table-grid-cell ${
                      isHeader ? 'lj-table-grid-cell-header' : selected ? 'lj-table-grid-cell-active' : ''
                    }`}
                  />
                );
              });
            })}
          </div>
          <p className="mt-1.5 text-[10px] text-gray-400">
            悬停选择行列后点击插入；默认包含 1 行表头
          </p>
        </div>
      )}
    </>
  );
};

export interface TableContextualToolbarProps {
  tableState: ActiveTableState;
  mode: 'wysiwyg' | 'split';
  isMacPlatform: boolean;
  onAction: (action: TableActionId) => void;
}

interface BarActionButton {
  id: TableActionId;
  label: string;
  tooltip: string;
  icon: React.ReactNode;
  enabled: boolean;
  pressed?: boolean;
  danger?: boolean;
  text?: string;
}

/**
 * Sticky contextual toolbar rendered inside `.lj-wiki-toolbar-dock` whenever the caret enters a table.
 */
export const TableContextualToolbar: React.FC<TableContextualToolbarProps> = ({
  tableState,
  mode,
  isMacPlatform,
  onAction,
}) => {
  if (!tableState.inTable) return null;

  const modEnterHint = isMacPlatform ? '⌘↩' : 'Ctrl+Enter';

  const rowActions: BarActionButton[] = [
    {
      id: 'addRowBefore',
      label: '上方插入行',
      tooltip: tableState.canAddRowBefore ? '在上方插入一行' : '表头上方无法插入行',
      icon: <ArrowUpToLine className="h-3.5 w-3.5" />,
      enabled: tableState.canAddRowBefore,
    },
    {
      id: 'addRowAfter',
      label: '下方插入行',
      tooltip: `在下方插入一行 (${modEnterHint})`,
      icon: <ArrowDownToLine className="h-3.5 w-3.5" />,
      enabled: tableState.canAddRowAfter,
      text: '加行',
    },
    {
      id: 'duplicateRow',
      label: '复制当前行',
      tooltip: tableState.canDuplicateRow ? '在下方复制当前行' : '表头行不支持复制',
      icon: <Copy className="h-3.5 w-3.5" />,
      enabled: tableState.canDuplicateRow,
    },
    {
      id: 'moveRowUp',
      label: '上移当前行',
      tooltip: tableState.canMoveRowUp ? '上移当前行' : '已位于最前数据行',
      icon: <ArrowUp className="h-3.5 w-3.5" />,
      enabled: tableState.canMoveRowUp,
    },
    {
      id: 'moveRowDown',
      label: '下移当前行',
      tooltip: tableState.canMoveRowDown ? '下移当前行' : '已位于最后一行',
      icon: <ArrowDown className="h-3.5 w-3.5" />,
      enabled: tableState.canMoveRowDown,
    },
    {
      id: 'deleteRow',
      label: '删除当前行',
      tooltip: tableState.canDeleteRow ? '删除当前行' : '表头行不可直接删除',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      enabled: tableState.canDeleteRow,
      danger: true,
      text: '删行',
    },
  ];

  const colActions: BarActionButton[] = [
    {
      id: 'addColBefore',
      label: '左侧插入列',
      tooltip: '在左侧插入一列',
      icon: <ArrowLeftToLine className="h-3.5 w-3.5" />,
      enabled: tableState.canAddColBefore,
    },
    {
      id: 'addColAfter',
      label: '右侧插入列',
      tooltip: '在右侧插入一列',
      icon: <ArrowRightToLine className="h-3.5 w-3.5" />,
      enabled: tableState.canAddColAfter,
      text: '加列',
    },
    {
      id: 'moveColLeft',
      label: '左移当前列',
      tooltip: tableState.canMoveColLeft ? '左移当前列' : '已位于最左侧列',
      icon: <ArrowLeft className="h-3.5 w-3.5" />,
      enabled: tableState.canMoveColLeft,
    },
    {
      id: 'moveColRight',
      label: '右移当前列',
      tooltip: tableState.canMoveColRight ? '右移当前列' : '已位于最右侧列',
      icon: <ArrowRight className="h-3.5 w-3.5" />,
      enabled: tableState.canMoveColRight,
    },
    {
      id: 'deleteCol',
      label: '删除当前列',
      tooltip: tableState.canDeleteCol ? '删除当前列' : '至少保留 1 列',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      enabled: tableState.canDeleteCol,
      danger: true,
      text: '删列',
    },
  ];

  const alignActions: BarActionButton[] = [
    {
      id: 'alignLeft',
      label: '列左对齐',
      tooltip: '当前列左对齐',
      icon: <AlignLeft className="h-3.5 w-3.5" />,
      enabled: true,
      pressed: tableState.columnAlign === 'left',
    },
    {
      id: 'alignCenter',
      label: '列居中对齐',
      tooltip: '当前列居中对齐',
      icon: <AlignCenter className="h-3.5 w-3.5" />,
      enabled: true,
      pressed: tableState.columnAlign === 'center',
    },
    {
      id: 'alignRight',
      label: '列右对齐',
      tooltip: '当前列右对齐',
      icon: <AlignRight className="h-3.5 w-3.5" />,
      enabled: true,
      pressed: tableState.columnAlign === 'right',
    },
  ];

  const extraActions: BarActionButton[] = [
    ...(mode === 'wysiwyg' && tableState.canToggleHeaderRow
      ? [
          {
            id: 'toggleHeaderRow' as const,
            label: tableState.hasHeaderRow ? '取消首行表头' : '设为首行表头',
            tooltip: tableState.hasHeaderRow ? '将首行转为普通数据行' : '将首行设为表头行',
            icon: <Rows3 className="h-3.5 w-3.5" />,
            enabled: true,
            pressed: tableState.hasHeaderRow,
            text: '表头',
          },
        ]
      : []),
    ...(mode === 'split' && tableState.canFormatTable
      ? [
          {
            id: 'formatTable' as const,
            label: '对齐表格竖线',
            tooltip: '自动对齐中英文列宽与管道符',
            icon: <Sparkles className="h-3.5 w-3.5" />,
            enabled: true,
            text: '对齐',
          },
        ]
      : []),
    {
      id: 'clearCell',
      label: '清空单元格',
      tooltip: tableState.rowIndex === -1 ? '分隔行不可清空' : '清空当前单元格内容',
      icon: <Eraser className="h-3.5 w-3.5" />,
      enabled: tableState.rowIndex !== -1,
    },
    {
      id: 'copyMarkdown',
      label: '复制表格 Markdown',
      tooltip: '复制整个表格的 Markdown 源码',
      icon: <Copy className="h-3.5 w-3.5" />,
      enabled: true,
    },
    {
      id: 'deleteTable',
      label: '删除整个表格',
      tooltip: '删除整个表格',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      enabled: true,
      danger: true,
      text: '删表',
    },
  ];

  const renderBtn = (item: BarActionButton) => (
    <FloatingTooltip key={item.id} label={item.tooltip} placement="top">
      <button
        type="button"
        aria-label={item.label}
        aria-disabled={!item.enabled}
        aria-pressed={item.pressed}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (!item.enabled) return;
          onAction(item.id);
        }}
        className={`lj-table-bar-btn ${item.danger ? 'lj-table-bar-btn-danger' : ''} ${
          item.pressed ? 'lj-table-bar-btn-active' : ''
        }`}
      >
        {item.icon}
        {item.text && <span>{item.text}</span>}
      </button>
    </FloatingTooltip>
  );

  return (
    <div
      role="toolbar"
      aria-label="表格编辑工具栏"
      data-table-context-toolbar="true"
      className="lj-table-context-bar"
    >
      <span className="lj-table-coord-badge" title="当前光标所在行列">
        <TableIcon className="h-3 w-3" />
        <span>
          {getRowLabel(tableState)} · {tableState.colIndex + 1}/{tableState.colCount}列
        </span>
      </span>

      <span role="separator" aria-orientation="vertical" className="lj-table-bar-sep" />

      <div role="group" aria-label="行操作" className="flex items-center gap-0.5">
        {rowActions.map(renderBtn)}
      </div>

      <span role="separator" aria-orientation="vertical" className="lj-table-bar-sep" />

      <div role="group" aria-label="列操作" className="flex items-center gap-0.5">
        {colActions.map(renderBtn)}
      </div>

      <span role="separator" aria-orientation="vertical" className="lj-table-bar-sep" />

      <div role="group" aria-label="列对齐" className="flex items-center gap-0.5">
        {alignActions.map(renderBtn)}
      </div>

      <span role="separator" aria-orientation="vertical" className="lj-table-bar-sep" />

      <div role="group" aria-label="表格操作" className="flex items-center gap-0.5">
        {extraActions.map(renderBtn)}
      </div>

      <span className="ml-auto hidden text-[10px] text-gray-400 xl:inline">
        右键单元格展开菜单 · Tab 切格
      </span>
    </div>
  );
};

export interface TableEdgeQuickHandlesProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  activeTableEl: HTMLTableElement | null;
  visible: boolean;
  onAppendRow: (tableEl: HTMLTableElement) => void;
  onAppendCol: (tableEl: HTMLTableElement) => void;
  onOpenMenu: (tableEl: HTMLTableElement, anchor: { x: number; y: number }) => void;
  onKeepAlive: (hovering: boolean) => void;
}

interface TableRectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * Feishu/Notion-style edge "+" bars and corner "⋯" menu button anchored to the hovered/active WYSIWYG table.
 */
export const TableEdgeQuickHandles: React.FC<TableEdgeQuickHandlesProps> = ({
  containerRef,
  activeTableEl,
  visible,
  onAppendRow,
  onAppendCol,
  onOpenMenu,
  onKeepAlive,
}) => {
  const [box, setBox] = useState<TableRectBox | null>(null);

  useLayoutEffect(() => {
    if (!visible || !activeTableEl || !containerRef.current) {
      setBox(null);
      return;
    }

    const measure = () => {
      const container = containerRef.current;
      if (!container || !activeTableEl.isConnected) {
        setBox(null);
        return;
      }
      const cRect = container.getBoundingClientRect();
      const tRect = activeTableEl.getBoundingClientRect();
      if (tRect.width === 0 || tRect.height === 0) {
        setBox(null);
        return;
      }
      setBox({
        top: tRect.top - cRect.top,
        left: tRect.left - cRect.left,
        width: tRect.width,
        height: tRect.height,
      });
    };

    measure();
    const raf = requestAnimationFrame(measure);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(activeTableEl);
    if (containerRef.current) ro?.observe(containerRef.current);

    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [activeTableEl, containerRef, visible]);

  if (!visible || !activeTableEl || !box) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-10"
      aria-hidden="false"
    >
      {/* Bottom edge quick "+ Row" bar */}
      <button
        type="button"
        aria-label="在表格末尾追加一行"
        title="在末尾追加一行"
        onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={() => onKeepAlive(true)}
        onMouseLeave={() => onKeepAlive(false)}
        onClick={() => onAppendRow(activeTableEl)}
        style={{
          top: `${box.top + box.height + 2}px`,
          left: `${box.left}px`,
          width: `${box.width}px`,
        }}
        className="lj-table-edge-add-row"
      >
        <Plus className="h-3 w-3" />
      </button>

      {/* Right edge quick "+ Column" bar */}
      <button
        type="button"
        aria-label="在表格右侧追加一列"
        title="在右侧追加一列"
        onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={() => onKeepAlive(true)}
        onMouseLeave={() => onKeepAlive(false)}
        onClick={() => onAppendCol(activeTableEl)}
        style={{
          top: `${box.top}px`,
          left: `${box.left + box.width + 2}px`,
          height: `${box.height}px`,
        }}
        className="lj-table-edge-add-col"
      >
        <Plus className="h-3 w-3" />
      </button>

      {/* Corner "⋯" visible menu trigger (touch & discoverability) */}
      <button
        type="button"
        aria-label="打开表格操作菜单"
        aria-haspopup="menu"
        title="表格操作菜单"
        onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={() => onKeepAlive(true)}
        onMouseLeave={() => onKeepAlive(false)}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onOpenMenu(activeTableEl, { x: r.right - 200, y: r.bottom + 4 });
        }}
        style={{
          top: `${Math.max(2, box.top - 22)}px`,
          left: `${Math.max(2, box.left + box.width - 24)}px`,
        }}
        className="lj-table-corner-trigger"
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};

export interface TableContextMenuProps {
  open: boolean;
  position: { x: number; y: number } | null;
  tableState: ActiveTableState;
  mode: 'wysiwyg' | 'split';
  isMacPlatform: boolean;
  onAction: (action: TableActionId) => void;
  onClose: () => void;
}

interface MenuEntry {
  id: TableActionId;
  label: string;
  icon: React.ReactNode;
  shortcut?: string;
  enabled: boolean;
  active?: boolean;
  danger?: boolean;
}

/**
 * Accessible right-click context menu for Markdown & WYSIWYG table cells with viewport-aware flipping.
 */
export const TableContextMenu: React.FC<TableContextMenuProps> = ({
  open,
  position,
  tableState,
  mode,
  isMacPlatform,
  onAction,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!open || !position) return;
    const rect = menuRef.current?.getBoundingClientRect();
    const width = rect?.width || 216;
    const height = rect?.height || 380;
    setCoords(clampMenuCoords(position.x, position.y, width, height, 8));
  }, [open, position, tableState.rowIndex, tableState.colIndex]);

  useEffect(() => {
    if (!open) return;
    const firstEnabled = menuRef.current?.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]:not([aria-disabled="true"])'
    );
    firstEnabled?.focus({ preventScroll: true });

    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      const items = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>(
          'button[role="menuitem"]:not([aria-disabled="true"])'
        ) || []
      );
      if (items.length === 0) return;
      const curIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(curIdx + 1) % items.length].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(curIdx - 1 + items.length) % items.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1].focus();
      }
    };
    const handleScroll = () => onClose();

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleScroll);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleScroll);
    };
  }, [open, onClose]);

  if (!open || !position) return null;

  const modEnterHint = isMacPlatform ? '⌘↩' : 'Ctrl+Enter';

  const groups: MenuEntry[][] = [
    [
      { id: 'addRowBefore', label: '在上方插入行', icon: <ArrowUpToLine className="h-3.5 w-3.5" />, enabled: tableState.canAddRowBefore },
      { id: 'addRowAfter', label: '在下方插入行', icon: <ArrowDownToLine className="h-3.5 w-3.5" />, shortcut: modEnterHint, enabled: tableState.canAddRowAfter },
      { id: 'duplicateRow', label: '复制当前行', icon: <Copy className="h-3.5 w-3.5" />, enabled: tableState.canDuplicateRow },
      { id: 'moveRowUp', label: '上移当前行', icon: <ArrowUp className="h-3.5 w-3.5" />, enabled: tableState.canMoveRowUp },
      { id: 'moveRowDown', label: '下移当前行', icon: <ArrowDown className="h-3.5 w-3.5" />, enabled: tableState.canMoveRowDown },
      { id: 'deleteRow', label: '删除当前行', icon: <Trash2 className="h-3.5 w-3.5" />, enabled: tableState.canDeleteRow, danger: true },
    ],
    [
      { id: 'addColBefore', label: '在左侧插入列', icon: <ArrowLeftToLine className="h-3.5 w-3.5" />, enabled: tableState.canAddColBefore },
      { id: 'addColAfter', label: '在右侧插入列', icon: <ArrowRightToLine className="h-3.5 w-3.5" />, enabled: tableState.canAddColAfter },
      { id: 'moveColLeft', label: '左移当前列', icon: <ArrowLeft className="h-3.5 w-3.5" />, enabled: tableState.canMoveColLeft },
      { id: 'moveColRight', label: '右移当前列', icon: <ArrowRight className="h-3.5 w-3.5" />, enabled: tableState.canMoveColRight },
      { id: 'deleteCol', label: '删除当前列', icon: <Trash2 className="h-3.5 w-3.5" />, enabled: tableState.canDeleteCol, danger: true },
    ],
    [
      { id: 'alignLeft', label: '当前列左对齐', icon: <AlignLeft className="h-3.5 w-3.5" />, enabled: true, active: tableState.columnAlign === 'left' },
      { id: 'alignCenter', label: '当前列居中对齐', icon: <AlignCenter className="h-3.5 w-3.5" />, enabled: true, active: tableState.columnAlign === 'center' },
      { id: 'alignRight', label: '当前列右对齐', icon: <AlignRight className="h-3.5 w-3.5" />, enabled: true, active: tableState.columnAlign === 'right' },
    ],
    [
      ...(mode === 'wysiwyg' && tableState.canToggleHeaderRow
        ? [
            {
              id: 'toggleHeaderRow' as const,
              label: tableState.hasHeaderRow ? '取消首行表头' : '设为首行表头',
              icon: <Rows3 className="h-3.5 w-3.5" />,
              enabled: true,
              active: tableState.hasHeaderRow,
            },
          ]
        : []),
      ...(mode === 'split' && tableState.canFormatTable
        ? [
            {
              id: 'formatTable' as const,
              label: '对齐表格竖线',
              icon: <Sparkles className="h-3.5 w-3.5" />,
              enabled: true,
            },
          ]
        : []),
      { id: 'clearCell', label: '清空单元格', icon: <Eraser className="h-3.5 w-3.5" />, enabled: tableState.rowIndex !== -1 },
      { id: 'copyMarkdown', label: '复制表格 Markdown', icon: <Copy className="h-3.5 w-3.5" />, enabled: true },
      { id: 'deleteTable', label: '删除整个表格', icon: <Trash2 className="h-3.5 w-3.5" />, enabled: true, danger: true },
    ],
  ];

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="表格操作菜单"
      style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
      className="lj-table-context-menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="lj-table-menu-header">
        <span className="inline-flex items-center gap-1 font-medium">
          <TableIcon className="h-3 w-3" /> 表格操作
        </span>
        <span className="font-mono text-[10px] tabular-nums opacity-70">
          {getRowLabel(tableState)} · {tableState.colIndex + 1}/{tableState.colCount}列
        </span>
      </div>

      {groups.map((group, gIdx) => (
        <div key={gIdx} className={gIdx > 0 ? 'lj-table-menu-group-sep' : ''}>
          {group.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              aria-disabled={!item.enabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (!item.enabled) return;
                onAction(item.id);
                onClose();
              }}
              className={`lj-table-menu-item ${item.danger ? 'lj-table-menu-item-danger' : ''} ${
                item.active ? 'lj-table-menu-item-active' : ''
              }`}
            >
              <span className="flex items-center gap-2">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {item.shortcut ? (
                <kbd className="lj-table-menu-kbd">{item.shortcut}</kbd>
              ) : item.active ? (
                <span className="text-[10px] font-semibold text-blue-600">当前</span>
              ) : null}
            </button>
          ))}
        </div>
      ))}

      <div className="lj-table-menu-footer">
        按住 Shift+右键 可打开系统菜单
      </div>
    </div>
  );
};
