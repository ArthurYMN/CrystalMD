import {
  isGfmTableSeparatorLine,
  parseGfmTableBlock,
  splitGfmTableRow,
  type GfmTableAlign,
  type ParsedGfmTable,
  type TextEditResult,
} from './markdownSourceTools.js';

export type TableAlign = GfmTableAlign;

export type TableActionId =
  | 'addRowBefore'
  | 'addRowAfter'
  | 'duplicateRow'
  | 'moveRowUp'
  | 'moveRowDown'
  | 'deleteRow'
  | 'addColBefore'
  | 'addColAfter'
  | 'moveColLeft'
  | 'moveColRight'
  | 'deleteCol'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'clearCell'
  | 'toggleHeaderRow'
  | 'formatTable'
  | 'copyMarkdown'
  | 'deleteTable';

export interface ActiveTableState {
  inTable: boolean;
  /** 0 = 表头行, -1 = 分隔行(仅源码), 1..N = 数据行 */
  rowIndex: number;
  colIndex: number;
  /** 总行数（含表头，不含分隔行） */
  rowCount: number;
  colCount: number;
  hasHeaderRow: boolean;
  columnAlign: TableAlign | null;
  canAddRowBefore: boolean;
  canAddRowAfter: boolean;
  canDuplicateRow: boolean;
  canMoveRowUp: boolean;
  canMoveRowDown: boolean;
  canDeleteRow: boolean;
  canAddColBefore: boolean;
  canAddColAfter: boolean;
  canMoveColLeft: boolean;
  canMoveColRight: boolean;
  canDeleteCol: boolean;
  canToggleHeaderRow: boolean;
  canFormatTable: boolean;
}

export const EMPTY_TABLE_STATE: ActiveTableState = {
  inTable: false,
  rowIndex: -1,
  colIndex: -1,
  rowCount: 0,
  colCount: 0,
  hasHeaderRow: false,
  columnAlign: null,
  canAddRowBefore: false,
  canAddRowAfter: false,
  canDuplicateRow: false,
  canMoveRowUp: false,
  canMoveRowDown: false,
  canDeleteRow: false,
  canAddColBefore: false,
  canAddColAfter: false,
  canMoveColLeft: false,
  canMoveColRight: false,
  canDeleteCol: false,
  canToggleHeaderRow: false,
  canFormatTable: false,
};

export interface GfmTableLocation {
  /** 0-based start line index of the table */
  startLine: number;
  /** 0-based inclusive end line index of the table */
  endLine: number;
  /** Character offset of the beginning of startLine */
  from: number;
  /** Character offset of the end of endLine (excluding trailing newline) */
  to: number;
  parsed: ParsedGfmTable;
  /** Explicit alignment markers from the separator row (null when plain `---`) */
  explicitAlignments: (TableAlign | null)[];
  /** 0 = header row, -1 = separator line, 1..rows.length = body row */
  rowIndex: number;
  /** 0-based column index */
  colIndex: number;
  /** Absolute offset of each line's start in doc */
  lineStarts: number[];
  /** Raw lines of the table */
  rawLines: string[];
}

export interface GfmTableActionResult {
  edit?: TextEditResult;
  copiedText?: string;
  message?: string;
}

function looksLikeTableRow(line: string): boolean {
  const trimmed = line.trim();
  return Boolean(trimmed && trimmed.includes('|'));
}

function getFenceLines(lines: string[]): boolean[] {
  const inside = new Array<boolean>(lines.length).fill(false);
  let openFenceChar = '';
  let openFenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const match = /^\s*(`{3,}|~{3,})/.exec(lines[i]);
    if (!openFenceChar) {
      if (match) {
        openFenceChar = match[1][0];
        openFenceLen = match[1].length;
        inside[i] = true;
      }
    } else {
      inside[i] = true;
      if (match && match[1][0] === openFenceChar && match[1].length >= openFenceLen) {
        const rest = lines[i].slice(match[0].length);
        if (/^\s*$/.test(rest)) {
          openFenceChar = '';
          openFenceLen = 0;
        }
      }
    }
  }

  return inside;
}

function escapeUnescapedPipes(cellText: string): string {
  let out = '';
  let inCode = false;
  for (let i = 0; i < cellText.length; i++) {
    const ch = cellText[i];
    if (ch === '\\' && i + 1 < cellText.length) {
      out += ch + cellText[i + 1];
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

/**
 * Generates a clean GFM Markdown table snippet with header row and empty body rows.
 */
export function generateMarkdownTableSnippet(rows: number, cols: number): string {
  const safeRows = Math.max(1, Math.min(20, Math.floor(rows) || 3));
  const safeCols = Math.max(1, Math.min(12, Math.floor(cols) || 3));
  const header = `| ${Array.from({ length: safeCols }, (_, i) => `列${i + 1}`).join(' | ')} |`;
  const sep = `| ${Array.from({ length: safeCols }, () => '---').join(' | ')} |`;
  const bodyCount = Math.max(0, safeRows - 1);
  const bodyRows = Array.from({ length: bodyCount }, () => `| ${Array.from({ length: safeCols }, () => '').join(' | ')} |`);
  return [header, sep, ...bodyRows].join('\n');
}

function isWideCodePoint(codePoint: number): boolean {
  return (
    codePoint >= 0x1100 &&
    (codePoint <= 0x115f ||
      codePoint === 0x2329 ||
      codePoint === 0x232a ||
      (codePoint >= 0x2e80 && codePoint <= 0x3247 && codePoint !== 0x303f) ||
      (codePoint >= 0x3250 && codePoint <= 0x4dbf) ||
      (codePoint >= 0x4e00 && codePoint <= 0xa4c6) ||
      (codePoint >= 0xa960 && codePoint <= 0xa97c) ||
      (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
      (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
      (codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
      (codePoint >= 0xfe30 && codePoint <= 0xfe6b) ||
      (codePoint >= 0xff01 && codePoint <= 0xff60) ||
      (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
      (codePoint >= 0x1b000 && codePoint <= 0x1b001) ||
      (codePoint >= 0x1f200 && codePoint <= 0x1f251) ||
      (codePoint >= 0x1f300 && codePoint <= 0x1faff) ||
      (codePoint >= 0x20000 && codePoint <= 0x3fffd))
  );
}

/**
 * Computes terminal/monospace visual display width for CJK, full-width punctuation, and ASCII.
 */
export function getVisualDisplayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    // Ignore combining diacritics and zero-width joiners/variation selectors
    if ((cp >= 0x0300 && cp <= 0x036f) || cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f)) {
      continue;
    }
    width += isWideCodePoint(cp) ? 2 : 1;
  }
  return width;
}

function padCellVisual(text: string, targetWidth: number): string {
  const gap = Math.max(0, targetWidth - getVisualDisplayWidth(text));
  return text + ' '.repeat(gap);
}

function parseExplicitAlignments(separatorLine: string, colCount: number): (TableAlign | null)[] {
  const cells = splitGfmTableRow(separatorLine);
  const out: (TableAlign | null)[] = [];
  for (let i = 0; i < colCount; i++) {
    const raw = (cells[i] || '---').trim();
    const startsColon = raw.startsWith(':');
    const endsColon = raw.endsWith(':');
    if (startsColon && endsColon) out.push('center');
    else if (endsColon) out.push('right');
    else if (startsColon) out.push('left');
    else out.push(null);
  }
  return out;
}

function buildSeparatorCell(align: TableAlign, explicit: TableAlign | null | undefined, width: number): string {
  if (align === 'center') {
    const dashes = Math.max(3, width - 2);
    return `:${'-'.repeat(dashes)}:`;
  }
  if (align === 'right') {
    const dashes = Math.max(3, width - 1);
    return `${'-'.repeat(dashes)}:`;
  }
  if (explicit === 'left') {
    const dashes = Math.max(3, width - 1);
    return `:${'-'.repeat(dashes)}`;
  }
  return '-'.repeat(Math.max(3, width));
}

export function serializeGfmTable(
  table: ParsedGfmTable,
  options?: { pretty?: boolean; explicitAlign?: (TableAlign | null)[] }
): string {
  const pretty = Boolean(options?.pretty);
  const colCount = Math.max(
    1,
    table.headers.length,
    table.alignments.length,
    ...table.rows.map((r) => r.length)
  );

  const normHeaders = Array.from({ length: colCount }, (_, i) => escapeUnescapedPipes(table.headers[i] ?? '').trim());
  const normRows = table.rows.map((r) =>
    Array.from({ length: colCount }, (_, i) => escapeUnescapedPipes(r[i] ?? '').trim())
  );
  const normAligns: TableAlign[] = Array.from({ length: colCount }, (_, i) => table.alignments[i] ?? 'left');
  const normExplicit: (TableAlign | null)[] = Array.from(
    { length: colCount },
    (_, i) => options?.explicitAlign?.[i] ?? (normAligns[i] === 'left' ? null : normAligns[i])
  );

  const colWidths = Array.from({ length: colCount }, (_, col) => {
    if (!pretty) return 3;
    const align = normAligns[col];
    const explicit = normExplicit[col];
    const minSepWidth = align === 'center' ? 5 : align === 'right' || explicit === 'left' ? 4 : 3;
    let w = Math.max(minSepWidth, getVisualDisplayWidth(normHeaders[col]));
    for (const row of normRows) {
      w = Math.max(w, getVisualDisplayWidth(row[col]));
    }
    return w;
  });

  const formatRow = (cells: string[]) =>
    `| ${cells
      .map((c, idx) => (pretty ? padCellVisual(c, colWidths[idx]) : c))
      .join(' | ')} |`;

  const sepRow = `| ${normAligns
    .map((align, idx) => buildSeparatorCell(align, normExplicit[idx], colWidths[idx]))
    .join(' | ')} |`;

  return [formatRow(normHeaders), sepRow, ...normRows.map(formatRow)].join('\n');
}

interface CellSpan {
  /** Content start offset (relative to line start) */
  start: number;
  /** Content end offset (relative to line start) */
  end: number;
  /** Start offset of trimmed content (relative to line start) */
  trimStart: number;
  /** End offset of trimmed content (relative to line start) */
  trimEnd: number;
  /** Index of pipe right before this cell (-1 if no leading pipe) */
  leftPipe: number;
  /** Index of pipe right after this cell (line.length if no trailing pipe) */
  rightPipe: number;
}

function getLineCellSpans(line: string): CellSpan[] {
  const pipeIndices: number[] = [];
  let inCode = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && i + 1 < line.length) {
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      continue;
    }
    if (ch === '|' && !inCode) {
      pipeIndices.push(i);
    }
  }

  const firstNonSpace = line.search(/\S/);
  const lastNonSpace = line.trimEnd().length - 1;
  const hasLeadingPipe = pipeIndices.length > 0 && pipeIndices[0] === firstNonSpace;
  const hasTrailingPipe = pipeIndices.length > 0 && pipeIndices[pipeIndices.length - 1] === lastNonSpace;

  const boundaries: number[] = [];
  if (!hasLeadingPipe) boundaries.push(-1);
  for (const idx of pipeIndices) boundaries.push(idx);
  if (!hasTrailingPipe) boundaries.push(line.length);

  const spans: CellSpan[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const leftPipe = boundaries[i];
    const rightPipe = boundaries[i + 1];
    const start = leftPipe + 1;
    const end = rightPipe;
    const slice = line.slice(start, end);
    const leadingWs = slice.length - slice.trimStart().length;
    const trailingWs = slice.length - slice.trimEnd().length;
    const trimStart = Math.min(end, start + leadingWs);
    const trimEnd = Math.max(trimStart, end - trailingWs);
    spans.push({ start, end, trimStart, trimEnd, leftPipe, rightPipe });
  }
  return spans;
}

function getColIndexAtLineColumn(line: string, lineCol: number, maxColCount: number): number {
  const spans = getLineCellSpans(line);
  if (spans.length === 0) return 0;
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (lineCol <= span.rightPipe) {
      return Math.max(0, Math.min(Math.max(0, maxColCount - 1), i));
    }
  }
  return Math.max(0, Math.min(Math.max(0, maxColCount - 1), spans.length - 1));
}

function getLineStarts(lines: string[]): number[] {
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  return starts;
}

function findLineIndexAtOffset(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      if (mid + 1 >= lineStarts.length || lineStarts[mid + 1] > offset) return mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return 0;
}

function getCellSelectionInSerializedTable(
  serialized: string,
  baseOffset: number,
  tableRowIndex: number,
  colIndex: number,
  selectText = false
): { start: number; end: number } {
  const lines = serialized.split('\n');
  const targetLineIdx =
    tableRowIndex === 0 ? 0 : tableRowIndex === -1 ? Math.min(1, lines.length - 1) : Math.min(lines.length - 1, tableRowIndex + 1);
  let lineStart = baseOffset;
  for (let i = 0; i < targetLineIdx; i++) {
    lineStart += lines[i].length + 1;
  }
  const line = lines[targetLineIdx] || '';
  const spans = getLineCellSpans(line);
  if (spans.length === 0) return { start: lineStart, end: lineStart };
  const clampedCol = Math.max(0, Math.min(spans.length - 1, colIndex));
  const span = spans[clampedCol];
  if (selectText && span.trimEnd > span.trimStart) {
    return { start: lineStart + span.trimStart, end: lineStart + span.trimEnd };
  }
  // Place caret right inside the cell (prefer trimmed start, or one space after pipe if empty)
  if (span.trimEnd > span.trimStart) {
    return { start: lineStart + span.trimStart, end: lineStart + span.trimStart };
  }
  const insideEmpty = span.leftPipe >= 0 && span.end - span.start >= 2 ? span.start + 1 : span.start;
  return { start: lineStart + insideEmpty, end: lineStart + insideEmpty };
}

/**
 * Finds the GFM table surrounding `offset`, ignoring fenced code blocks.
 */
export function findGfmTableAtOffset(doc: string, offset: number): GfmTableLocation | null {
  const clampedOffset = Math.max(0, Math.min(doc.length, offset));
  const lines = doc.split('\n');
  const lineStarts = getLineStarts(lines);
  const fenceLines = getFenceLines(lines);
  const lineIdx = findLineIndexAtOffset(lineStarts, clampedOffset);

  if (fenceLines[lineIdx] || !looksLikeTableRow(lines[lineIdx] || '')) return null;

  let startLine = lineIdx;
  while (startLine > 0 && !fenceLines[startLine - 1] && looksLikeTableRow(lines[startLine - 1])) {
    startLine--;
  }
  let endLine = lineIdx;
  while (endLine + 1 < lines.length && !fenceLines[endLine + 1] && looksLikeTableRow(lines[endLine + 1])) {
    endLine++;
  }
  if (endLine - startLine < 1) return null;

  const rawLines = lines.slice(startLine, endLine + 1);
  // Make sure header + separator actually start at startLine
  if (!isGfmTableSeparatorLine(rawLines[1] || '')) return null;
  const parsed = parseGfmTableBlock(rawLines);
  if (!parsed) return null;

  const colCount = parsed.headers.length;
  const explicitAlignments = parseExplicitAlignments(rawLines[1], colCount);
  const from = lineStarts[startLine];
  const to = lineStarts[endLine] + lines[endLine].length;
  const lineCol = clampedOffset - lineStarts[lineIdx];
  const colIndex = getColIndexAtLineColumn(lines[lineIdx], lineCol, colCount);

  let rowIndex: number;
  if (lineIdx === startLine) rowIndex = 0;
  else if (lineIdx === startLine + 1) rowIndex = -1;
  else rowIndex = lineIdx - startLine - 1;

  return {
    startLine,
    endLine,
    from,
    to,
    parsed,
    explicitAlignments,
    rowIndex,
    colIndex,
    lineStarts,
    rawLines,
  };
}

export function getSourceTableState(doc: string, offset: number): ActiveTableState {
  const loc = findGfmTableAtOffset(doc, offset);
  if (!loc) return EMPTY_TABLE_STATE;

  const colCount = loc.parsed.headers.length;
  const rowCount = loc.parsed.rows.length + 1; // include header
  const isBodyRow = loc.rowIndex >= 1;
  const columnAlign = loc.parsed.alignments[loc.colIndex] ?? 'left';

  return {
    inTable: true,
    rowIndex: loc.rowIndex,
    colIndex: loc.colIndex,
    rowCount,
    colCount,
    hasHeaderRow: true,
    columnAlign,
    canAddRowBefore: isBodyRow,
    canAddRowAfter: true,
    canDuplicateRow: isBodyRow,
    canMoveRowUp: isBodyRow && loc.rowIndex > 1,
    canMoveRowDown: isBodyRow && loc.rowIndex < loc.parsed.rows.length,
    canDeleteRow: isBodyRow,
    canAddColBefore: true,
    canAddColAfter: true,
    canMoveColLeft: loc.colIndex > 0,
    canMoveColRight: loc.colIndex < colCount - 1,
    canDeleteCol: colCount > 1,
    canToggleHeaderRow: false,
    canFormatTable: true,
  };
}

export function applyGfmTableAction(
  doc: string,
  fromOffset: number,
  _toOffset: number,
  action: TableActionId
): GfmTableActionResult | null {
  const loc = findGfmTableAtOffset(doc, fromOffset);
  if (!loc) return null;

  const { parsed, explicitAlignments, rowIndex, colIndex, from, to, rawLines } = loc;
  const headers = [...parsed.headers];
  const alignments = [...parsed.alignments];
  const explicit = [...explicitAlignments];
  const rows = parsed.rows.map((r) => [...r]);
  const colCount = headers.length;
  const makeEmptyRow = () => Array.from({ length: colCount }, () => '');

  let nextRowIndex = rowIndex;
  let nextColIndex = colIndex;
  let pretty = false;
  let message: string | undefined;

  switch (action) {
    case 'copyMarkdown':
      return {
        copiedText: rawLines.join('\n'),
        message: '已复制表格 Markdown',
      };

    case 'deleteTable': {
      let delFrom = from;
      let delTo = to;
      if (delTo < doc.length && doc[delTo] === '\n') {
        delTo += 1;
        if (delTo < doc.length && doc[delTo] === '\n') {
          delTo += 1;
        }
      } else if (delFrom > 0 && doc[delFrom - 1] === '\n') {
        delFrom -= 1;
      }
      const nextText = doc.slice(0, delFrom) + doc.slice(delTo);
      const caret = Math.max(0, Math.min(nextText.length, delFrom));
      return {
        edit: { text: nextText, selectionStart: caret, selectionEnd: caret },
        message: '已删除表格',
      };
    }

    case 'addRowBefore': {
      if (rowIndex < 1) return null;
      const insertIdx = rowIndex - 1;
      rows.splice(insertIdx, 0, makeEmptyRow());
      nextRowIndex = rowIndex;
      nextColIndex = 0;
      break;
    }

    case 'addRowAfter': {
      const insertIdx = rowIndex <= 0 ? 0 : rowIndex;
      rows.splice(insertIdx, 0, makeEmptyRow());
      nextRowIndex = insertIdx + 1;
      nextColIndex = 0;
      break;
    }

    case 'duplicateRow': {
      if (rowIndex < 1) return null;
      const bodyIdx = rowIndex - 1;
      rows.splice(bodyIdx + 1, 0, [...rows[bodyIdx]]);
      nextRowIndex = rowIndex + 1;
      nextColIndex = colIndex;
      break;
    }

    case 'moveRowUp': {
      if (rowIndex <= 1) return null;
      const bodyIdx = rowIndex - 1;
      [rows[bodyIdx - 1], rows[bodyIdx]] = [rows[bodyIdx], rows[bodyIdx - 1]];
      nextRowIndex = rowIndex - 1;
      break;
    }

    case 'moveRowDown': {
      if (rowIndex < 1 || rowIndex >= rows.length) return null;
      const bodyIdx = rowIndex - 1;
      [rows[bodyIdx], rows[bodyIdx + 1]] = [rows[bodyIdx + 1], rows[bodyIdx]];
      nextRowIndex = rowIndex + 1;
      break;
    }

    case 'deleteRow': {
      if (rowIndex < 1) return null;
      const bodyIdx = rowIndex - 1;
      rows.splice(bodyIdx, 1);
      if (rows.length === 0) {
        nextRowIndex = 0;
      } else {
        nextRowIndex = Math.min(rowIndex, rows.length);
      }
      nextColIndex = colIndex;
      break;
    }

    case 'addColBefore': {
      headers.splice(colIndex, 0, `列${colCount + 1}`);
      alignments.splice(colIndex, 0, 'left');
      explicit.splice(colIndex, 0, null);
      for (const r of rows) r.splice(colIndex, 0, '');
      nextColIndex = colIndex;
      break;
    }

    case 'addColAfter': {
      const insertCol = colIndex + 1;
      headers.splice(insertCol, 0, `列${colCount + 1}`);
      alignments.splice(insertCol, 0, 'left');
      explicit.splice(insertCol, 0, null);
      for (const r of rows) r.splice(insertCol, 0, '');
      nextColIndex = insertCol;
      break;
    }

    case 'moveColLeft': {
      if (colIndex <= 0) return null;
      const target = colIndex - 1;
      [headers[target], headers[colIndex]] = [headers[colIndex], headers[target]];
      [alignments[target], alignments[colIndex]] = [alignments[colIndex], alignments[target]];
      [explicit[target], explicit[colIndex]] = [explicit[colIndex], explicit[target]];
      for (const r of rows) {
        [r[target], r[colIndex]] = [r[colIndex], r[target]];
      }
      nextColIndex = target;
      break;
    }

    case 'moveColRight': {
      if (colIndex >= colCount - 1) return null;
      const target = colIndex + 1;
      [headers[colIndex], headers[target]] = [headers[target], headers[colIndex]];
      [alignments[colIndex], alignments[target]] = [alignments[target], alignments[colIndex]];
      [explicit[colIndex], explicit[target]] = [explicit[target], explicit[colIndex]];
      for (const r of rows) {
        [r[colIndex], r[target]] = [r[target], r[colIndex]];
      }
      nextColIndex = target;
      break;
    }

    case 'deleteCol': {
      if (colCount <= 1) return null;
      headers.splice(colIndex, 1);
      alignments.splice(colIndex, 1);
      explicit.splice(colIndex, 1);
      for (const r of rows) r.splice(colIndex, 1);
      nextColIndex = Math.max(0, Math.min(colIndex, headers.length - 1));
      break;
    }

    case 'alignLeft':
      alignments[colIndex] = 'left';
      explicit[colIndex] = 'left';
      break;

    case 'alignCenter':
      alignments[colIndex] = 'center';
      explicit[colIndex] = 'center';
      break;

    case 'alignRight':
      alignments[colIndex] = 'right';
      explicit[colIndex] = 'right';
      break;

    case 'clearCell':
      if (rowIndex === 0) {
        headers[colIndex] = '';
      } else if (rowIndex >= 1) {
        rows[rowIndex - 1][colIndex] = '';
      } else {
        return null;
      }
      break;

    case 'formatTable':
      pretty = true;
      message = '已对齐表格竖线';
      break;

    case 'toggleHeaderRow':
      return null;
  }

  const serialized = serializeGfmTable({ headers, alignments, rows }, { pretty, explicitAlign: explicit });
  const nextText = doc.slice(0, from) + serialized + doc.slice(to);
  const caret = getCellSelectionInSerializedTable(serialized, from, nextRowIndex, nextColIndex, false);
  return {
    edit: {
      text: nextText,
      selectionStart: caret.start,
      selectionEnd: caret.end,
    },
    message,
  };
}

/**
 * Navigates between GFM table cells on Tab / Shift+Tab, skipping the separator row.
 * Pressing Tab in the last cell of the last row appends a new empty row and focuses its first cell.
 */
export function navigateGfmTableCell(
  doc: string,
  offset: number,
  direction: 'next' | 'prev'
): TextEditResult | null {
  const loc = findGfmTableAtOffset(doc, offset);
  if (!loc) return null;

  const { parsed, explicitAlignments, rowIndex, colIndex, from, to, rawLines } = loc;
  const colCount = parsed.headers.length;
  const lastBodyRow = parsed.rows.length;
  const serializedCurrent = rawLines.join('\n');

  if (direction === 'next') {
    let targetRow = rowIndex;
    let targetCol = colIndex + 1;
    if (rowIndex === -1) {
      targetRow = lastBodyRow > 0 ? 1 : 0;
      targetCol = 0;
    } else if (targetCol >= colCount) {
      targetCol = 0;
      targetRow = rowIndex + 1;
    }

    if (targetRow > lastBodyRow) {
      const added = applyGfmTableAction(doc, offset, offset, 'addRowAfter');
      if (added?.edit) {
        return added.edit;
      }
      const nextRows = [...parsed.rows.map((r) => [...r]), Array.from({ length: colCount }, () => '')];
      const nextSerialized = serializeGfmTable(
        { headers: parsed.headers, alignments: parsed.alignments, rows: nextRows },
        { explicitAlign: explicitAlignments }
      );
      const nextDoc = doc.slice(0, from) + nextSerialized + doc.slice(to);
      const sel = getCellSelectionInSerializedTable(nextSerialized, from, lastBodyRow + 1, 0, false);
      return { text: nextDoc, selectionStart: sel.start, selectionEnd: sel.end };
    }

    const sel = getCellSelectionInSerializedTable(serializedCurrent, from, targetRow, targetCol, true);
    return { text: doc, selectionStart: sel.start, selectionEnd: sel.end };
  }

  // direction === 'prev'
  let targetRow = rowIndex;
  let targetCol = colIndex - 1;
  if (rowIndex === -1) {
    targetRow = 0;
    targetCol = colCount - 1;
  } else if (targetCol < 0) {
    targetRow = rowIndex - 1;
    targetCol = colCount - 1;
  }

  if (targetRow < 0) {
    // Already at first header cell: keep caret there cleanly
    const sel = getCellSelectionInSerializedTable(serializedCurrent, from, 0, 0, true);
    return { text: doc, selectionStart: sel.start, selectionEnd: sel.end };
  }

  const sel = getCellSelectionInSerializedTable(serializedCurrent, from, targetRow, targetCol, true);
  return { text: doc, selectionStart: sel.start, selectionEnd: sel.end };
}
