import type { Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import {
  CellSelection,
  TableMap,
  findTable,
  isInTable,
  moveTableColumn,
  moveTableRow,
  rowIsHeader,
  selectedRect,
} from '@tiptap/pm/tables';
import {
  EMPTY_TABLE_STATE,
  type ActiveTableState,
  type TableActionId,
  type TableAlign,
} from './markdownTableTools.js';

function normalizeTableAlign(raw: unknown): TableAlign | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'center' || v === 'right' || v === 'left') return v;
  return null;
}

function escapeUnescapedCellPipes(text: string): string {
  let out = '';
  let inCode = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      out += ch + text[i + 1];
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      out += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      out += '\\|';
      continue;
    }
    out += ch;
  }
  return out;
}

function readCellAlignFromDom(cell: Element | undefined): TableAlign | null {
  if (!cell) return null;
  const htmlEl = cell as HTMLElement;
  return (
    normalizeTableAlign(htmlEl.getAttribute?.('data-align')) ||
    normalizeTableAlign(htmlEl.getAttribute?.('align')) ||
    normalizeTableAlign(htmlEl.style?.textAlign)
  );
}

/**
 * Serializes an HTML <table> element to GFM Markdown, preserving column alignment and optional inline formatting.
 */
export function serializeTableElementToMarkdown(
  tableEl: HTMLTableElement,
  turndownCell?: (html: string) => string
): string {
  const rows = Array.from(tableEl.querySelectorAll('tr'));
  if (rows.length === 0) return '';

  const cellElements = rows.map((tr) => Array.from(tr.children));
  const colCount = Math.max(1, ...cellElements.map((cells) => cells.length));

  const alignments: (TableAlign | null)[] = Array.from({ length: colCount }, (_, colIdx) => {
    const headerCell = cellElements[0]?.[colIdx];
    const bodyCell = cellElements[1]?.[colIdx];
    return readCellAlignFromDom(headerCell) || readCellAlignFromDom(bodyCell);
  });

  const matrix = cellElements.map((cells) =>
    cells.map((cell) => {
      if (turndownCell) {
        const raw = turndownCell(cell.innerHTML || '');
        const singleLine = raw
          .replace(/\r\n/g, '\n')
          .replace(/\n{2,}/g, '<br>')
          .replace(/\n/g, '<br>')
          .trim();
        return escapeUnescapedCellPipes(singleLine);
      }
      return escapeUnescapedCellPipes((cell.textContent || '').replace(/\s+/g, ' ').trim());
    })
  );

  const padRow = (r: string[]) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return `| ${copy.join(' | ')} |`;
  };

  const sep = `| ${alignments
    .map((align) => {
      if (align === 'center') return ':---:';
      if (align === 'right') return '---:';
      if (align === 'left') return ':---';
      return '---';
    })
    .join(' | ')} |`;

  const header = padRow(matrix[0]);
  const body = matrix.slice(1).map(padRow);
  return [header, sep, ...body].join('\n');
}

export function getWysiwygTableState(editor: Editor | null): ActiveTableState {
  if (!editor || editor.isDestroyed) return EMPTY_TABLE_STATE;
  const { state } = editor;
  if (!isInTable(state)) return EMPTY_TABLE_STATE;

  try {
    const rect = selectedRect(state);
    const { map, table, top, left } = rect;
    const rowCount = map.height;
    const colCount = map.width;
    const hasHeaderRow = rowIsHeader(map, table, 0);

    const headerCellRelPos = map.map[left];
    const activeCellRelPos = map.map[top * colCount + left];
    const headerNode = headerCellRelPos !== undefined ? table.nodeAt(headerCellRelPos) : null;
    const activeNode = activeCellRelPos !== undefined ? table.nodeAt(activeCellRelPos) : null;
    const columnAlign: TableAlign =
      normalizeTableAlign(headerNode?.attrs?.textAlign) ||
      normalizeTableAlign(activeNode?.attrs?.textAlign) ||
      'left';

    const onHeaderRow = hasHeaderRow && top === 0;
    const minBodyRow = hasHeaderRow ? 1 : 0;

    return {
      inTable: true,
      rowIndex: top,
      colIndex: left,
      rowCount,
      colCount,
      hasHeaderRow,
      columnAlign,
      canAddRowBefore: !onHeaderRow,
      canAddRowAfter: true,
      canDuplicateRow: !onHeaderRow,
      canMoveRowUp: !onHeaderRow && top > minBodyRow,
      canMoveRowDown: !onHeaderRow && top < rowCount - 1,
      canDeleteRow: !onHeaderRow && rowCount > 1,
      canAddColBefore: true,
      canAddColAfter: true,
      canMoveColLeft: left > 0,
      canMoveColRight: left < colCount - 1,
      canDeleteCol: colCount > 1,
      canToggleHeaderRow: true,
      canFormatTable: false,
    };
  } catch {
    return EMPTY_TABLE_STATE;
  }
}

export function focusTableCellByCoords(
  editor: Editor,
  tablePos: number,
  rowIdx: number,
  colIdx: number
): boolean {
  const { state, view } = editor;
  const tableNode = state.doc.nodeAt(tablePos);
  if (!tableNode || tableNode.type.name !== 'table') return false;
  const map = TableMap.get(tableNode);
  const safeRow = Math.max(0, Math.min(map.height - 1, rowIdx));
  const safeCol = Math.max(0, Math.min(map.width - 1, colIdx));
  const relPos = map.map[safeRow * map.width + safeCol];
  if (relPos === undefined) return false;
  const absCellPos = tablePos + 1 + relPos;
  const $target = state.doc.resolve(Math.min(state.doc.content.size, absCellPos + 1));
  const tr = state.tr.setSelection(TextSelection.near($target)).scrollIntoView();
  view.dispatch(tr);
  view.focus();
  return true;
}

/**
 * Places the cursor inside the right-clicked table cell unless it is already part of the active selection.
 */
export function focusCellFromDomElement(editor: Editor, cellEl: HTMLTableCellElement): boolean {
  if (!editor || editor.isDestroyed) return false;
  const { state, view } = editor;
  try {
    const insidePos = view.posAtDOM(cellEl, 0);
    const { selection } = state;

    if (selection instanceof CellSelection) {
      let alreadySelected = false;
      selection.forEachCell((_node, pos) => {
        const end = pos + _node.nodeSize;
        if (insidePos >= pos && insidePos <= end) {
          alreadySelected = true;
        }
      });
      if (alreadySelected) {
        view.focus();
        return true;
      }
    } else if (isInTable(state)) {
      const domNode = view.domAtPos(selection.from).node;
      const activeCell =
        domNode instanceof HTMLElement ? domNode.closest('td, th') : domNode.parentElement?.closest('td, th');
      if (activeCell === cellEl) {
        view.focus();
        return true;
      }
    }

    const $pos = state.doc.resolve(Math.min(state.doc.content.size, insidePos));
    const tr = state.tr.setSelection(TextSelection.near($pos));
    view.dispatch(tr);
    view.focus();
    return true;
  } catch {
    return false;
  }
}

function getActiveTableDomElement(editor: Editor): HTMLTableElement | null {
  const { state, view } = editor;
  if (!isInTable(state)) return null;
  const found = findTable(state.selection.$from);
  if (!found) return null;
  const dom = view.nodeDOM(found.pos);
  if (dom instanceof HTMLTableElement) return dom;
  if (dom instanceof HTMLElement) {
    return dom.querySelector('table');
  }
  return null;
}

function selectColumnAlignment(editor: Editor, align: TableAlign): boolean {
  const { state, view } = editor;
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  const { map, table, tableStart, left } = rect;
  const tr = state.tr;
  const visited = new Set<number>();

  for (let row = 0; row < map.height; row++) {
    const relPos = map.map[row * map.width + left];
    if (relPos === undefined || visited.has(relPos)) continue;
    visited.add(relPos);
    const cellNode = table.nodeAt(relPos);
    if (!cellNode) continue;
    tr.setNodeMarkup(tableStart + relPos, undefined, {
      ...cellNode.attrs,
      textAlign: align,
    });
  }

  if (visited.size === 0) return false;
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

function duplicateActiveRow(editor: Editor): boolean {
  const { state, view } = editor;
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  const { map, table, tableStart, top } = rect;
  const hasHeader = rowIsHeader(map, table, 0);
  if (hasHeader && top === 0) return false;

  const rowNode = table.child(top);
  let insertPos = tableStart;
  for (let i = 0; i <= top; i++) {
    insertPos += table.child(i).nodeSize;
  }
  const clonedRow = rowNode.copy(rowNode.content);
  const tr = state.tr.insert(insertPos, clonedRow);
  view.dispatch(tr.scrollIntoView());
  focusTableCellByCoords(editor, tableStart - 1, top + 1, 0);
  return true;
}

function clearActiveCells(editor: Editor): boolean {
  const { state, view } = editor;
  if (!isInTable(state)) return false;
  const paragraphType = state.schema.nodes.paragraph;
  if (!paragraphType) return false;

  const cellPositions: { pos: number; nodeSize: number }[] = [];
  if (state.selection instanceof CellSelection) {
    state.selection.forEachCell((node: { nodeSize: number }, pos: number) => {
      cellPositions.push({ pos, nodeSize: node.nodeSize });
    });
  } else {
    const $from = state.selection.$from;
    for (let depth = $from.depth; depth > 0; depth--) {
      const node = $from.node(depth);
      if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
        cellPositions.push({ pos: $from.before(depth), nodeSize: node.nodeSize });
        break;
      }
    }
  }
  if (cellPositions.length === 0) return false;

  const tr = state.tr;
  cellPositions
    .sort((a, b) => b.pos - a.pos)
    .forEach(({ pos, nodeSize }) => {
      const from = pos + 1;
      const to = pos + nodeSize - 1;
      const emptyPara = paragraphType.createAndFill();
      if (emptyPara) {
        tr.replaceWith(from, to, emptyPara);
      }
    });

  const firstPos = cellPositions[cellPositions.length - 1].pos;
  const mappedFirst = tr.mapping.map(firstPos + 1);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, mappedFirst))));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

export function runWysiwygTableAction(
  editor: Editor,
  action: TableActionId,
  opts?: { tableEl?: HTMLTableElement | null; serializeTable?: (el: HTMLTableElement) => string }
): { ok: boolean; copiedText?: string; message?: string } {
  if (!editor || editor.isDestroyed) return { ok: false };

  if (action === 'copyMarkdown') {
    const tableEl = opts?.tableEl || getActiveTableDomElement(editor);
    if (!tableEl) return { ok: false };
    const md = opts?.serializeTable ? opts.serializeTable(tableEl) : serializeTableElementToMarkdown(tableEl);
    return { ok: true, copiedText: md, message: '已复制表格 Markdown' };
  }

  const { state } = editor;
  if (!isInTable(state)) return { ok: false };
  const tableState = getWysiwygTableState(editor);
  const found = findTable(state.selection.$from);
  if (!found) return { ok: false };
  const tablePos = found.pos;

  switch (action) {
    case 'addRowBefore': {
      if (!tableState.canAddRowBefore) return { ok: false };
      const ok = editor.chain().focus().addRowBefore().run();
      if (ok) focusTableCellByCoords(editor, tablePos, tableState.rowIndex, 0);
      return { ok };
    }
    case 'addRowAfter': {
      const ok = editor.chain().focus().addRowAfter().run();
      if (ok) focusTableCellByCoords(editor, tablePos, tableState.rowIndex + 1, 0);
      return { ok };
    }
    case 'duplicateRow': {
      if (!tableState.canDuplicateRow) return { ok: false };
      return { ok: duplicateActiveRow(editor) };
    }
    case 'moveRowUp': {
      if (!tableState.canMoveRowUp) return { ok: false };
      const targetRow = tableState.rowIndex - 1;
      const ok = moveTableRow({ from: tableState.rowIndex, to: targetRow, select: false })(editor.state, editor.view.dispatch);
      if (ok) focusTableCellByCoords(editor, tablePos, targetRow, tableState.colIndex);
      return { ok };
    }
    case 'moveRowDown': {
      if (!tableState.canMoveRowDown) return { ok: false };
      const targetRow = tableState.rowIndex + 1;
      const ok = moveTableRow({ from: tableState.rowIndex, to: targetRow, select: false })(editor.state, editor.view.dispatch);
      if (ok) focusTableCellByCoords(editor, tablePos, targetRow, tableState.colIndex);
      return { ok };
    }
    case 'deleteRow': {
      if (!tableState.canDeleteRow) return { ok: false };
      const ok = editor.chain().focus().deleteRow().run();
      return { ok };
    }
    case 'addColBefore': {
      const ok = editor.chain().focus().addColumnBefore().run();
      if (ok) focusTableCellByCoords(editor, tablePos, tableState.rowIndex, tableState.colIndex);
      return { ok };
    }
    case 'addColAfter': {
      const ok = editor.chain().focus().addColumnAfter().run();
      if (ok) focusTableCellByCoords(editor, tablePos, tableState.rowIndex, tableState.colIndex + 1);
      return { ok };
    }
    case 'moveColLeft': {
      if (!tableState.canMoveColLeft) return { ok: false };
      const targetCol = tableState.colIndex - 1;
      const ok = moveTableColumn({ from: tableState.colIndex, to: targetCol, select: false })(
        editor.state,
        editor.view.dispatch
      );
      if (ok) focusTableCellByCoords(editor, tablePos, tableState.rowIndex, targetCol);
      return { ok };
    }
    case 'moveColRight': {
      if (!tableState.canMoveColRight) return { ok: false };
      const targetCol = tableState.colIndex + 1;
      const ok = moveTableColumn({ from: tableState.colIndex, to: targetCol, select: false })(
        editor.state,
        editor.view.dispatch
      );
      if (ok) focusTableCellByCoords(editor, tablePos, tableState.rowIndex, targetCol);
      return { ok };
    }
    case 'deleteCol': {
      if (!tableState.canDeleteCol) return { ok: false };
      const ok = editor.chain().focus().deleteColumn().run();
      return { ok };
    }
    case 'alignLeft':
      return { ok: selectColumnAlignment(editor, 'left') };
    case 'alignCenter':
      return { ok: selectColumnAlignment(editor, 'center') };
    case 'alignRight':
      return { ok: selectColumnAlignment(editor, 'right') };
    case 'clearCell':
      return { ok: clearActiveCells(editor) };
    case 'toggleHeaderRow':
      return { ok: editor.chain().focus().toggleHeaderRow().run() };
    case 'deleteTable':
      return { ok: editor.chain().focus().deleteTable().run(), message: '已删除表格' };
    case 'formatTable':
      return { ok: false };
  }
}

function resolveTableFromDom(editor: Editor, tableEl: HTMLTableElement): { pos: number; map: TableMap } | null {
  try {
    const rawPos = editor.view.posAtDOM(tableEl, 0);
    const $pos = editor.state.doc.resolve(Math.min(editor.state.doc.content.size, rawPos));
    const found = findTable($pos);
    if (!found) return null;
    return { pos: found.pos, map: TableMap.get(found.node) };
  } catch {
    return null;
  }
}

/**
 * Appends a row to the bottom of the specified table DOM node and focuses its first cell.
 */
export function appendRowAtTableBottom(editor: Editor, tableEl: HTMLTableElement): boolean {
  if (!editor || editor.isDestroyed) return false;
  const resolved = resolveTableFromDom(editor, tableEl);
  if (!resolved) return false;
  const lastRow = resolved.map.height - 1;
  if (!focusTableCellByCoords(editor, resolved.pos, lastRow, 0)) return false;
  const ok = editor.chain().focus().addRowAfter().run();
  if (ok) focusTableCellByCoords(editor, resolved.pos, lastRow + 1, 0);
  return ok;
}

/**
 * Appends a column to the right edge of the specified table DOM node and focuses the new header cell.
 */
export function appendColAtTableRight(editor: Editor, tableEl: HTMLTableElement): boolean {
  if (!editor || editor.isDestroyed) return false;
  const resolved = resolveTableFromDom(editor, tableEl);
  if (!resolved) return false;
  const lastCol = resolved.map.width - 1;
  if (!focusTableCellByCoords(editor, resolved.pos, 0, lastCol)) return false;
  const ok = editor.chain().focus().addColumnAfter().run();
  if (ok) focusTableCellByCoords(editor, resolved.pos, 0, lastCol + 1);
  return ok;
}
