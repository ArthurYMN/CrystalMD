export type HeadingLevelValue = 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';

export type InlineFormatMarker = '**' | '*' | '~~' | '==' | '`';

export type LinePrefixKind = 'bullet' | 'ordered' | 'task' | 'quote';

export interface ActiveMarkdownFormats {
  heading: HeadingLevelValue;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  highlight: boolean;
  code: boolean;
  bulletList: boolean;
  orderedList: boolean;
  taskList: boolean;
  blockquote: boolean;
  codeBlock: boolean;
  table: boolean;
}

export interface CursorPosition {
  line: number;
  col: number;
  totalLines: number;
  selectedChars: number;
  selectedLines: number;
}

export interface TextEditResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

export interface MarkdownLinkTarget {
  kind: 'wiki' | 'file' | 'external' | 'anchor';
  target: string;
  label: string;
  from: number;
  to: number;
}

export type GfmTableAlign = 'left' | 'center' | 'right';

export interface ParsedGfmTable {
  headers: string[];
  alignments: GfmTableAlign[];
  rows: string[][];
}

export const EMPTY_ACTIVE_FORMATS: ActiveMarkdownFormats = {
  heading: 'p',
  bold: false,
  italic: false,
  strike: false,
  highlight: false,
  code: false,
  bulletList: false,
  orderedList: false,
  taskList: false,
  blockquote: false,
  codeBlock: false,
  table: false,
};

export const INITIAL_CURSOR_POSITION: CursorPosition = {
  line: 1,
  col: 1,
  totalLines: 1,
  selectedChars: 0,
  selectedLines: 1,
};

interface LineRangeInfo {
  start: number;
  end: number;
  index: number;
  text: string;
}

function clampOffset(doc: string, pos: number): number {
  if (!Number.isFinite(pos)) return 0;
  return Math.max(0, Math.min(doc.length, Math.floor(pos)));
}

function normalizeSelection(doc: string, from: number, to: number): { start: number; end: number } {
  const a = clampOffset(doc, from);
  const b = clampOffset(doc, to);
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

function getLineStart(doc: string, offset: number): number {
  if (offset <= 0) return 0;
  const idx = doc.lastIndexOf('\n', offset - 1);
  return idx === -1 ? 0 : idx + 1;
}

function getLineEnd(doc: string, offset: number): number {
  const idx = doc.indexOf('\n', offset);
  return idx === -1 ? doc.length : idx;
}

function getSelectedLineSpan(
  doc: string,
  start: number,
  end: number
): { blockStart: number; blockEnd: number; lines: string[] } {
  const blockStart = getLineStart(doc, start);
  // If multi-line selection ends exactly at start of a new line, exclude that trailing empty line
  const effectiveEnd = end > start && doc[end - 1] === '\n' ? end - 1 : end;
  const blockEnd = getLineEnd(doc, effectiveEnd);
  return {
    blockStart,
    blockEnd,
    lines: doc.slice(blockStart, blockEnd).split('\n'),
  };
}

function getLineInfoAt(doc: string, offset: number): LineRangeInfo {
  const safe = clampOffset(doc, offset);
  const start = getLineStart(doc, safe);
  const end = getLineEnd(doc, safe);
  let index = 0;
  for (let i = 0; i < start; i++) {
    if (doc.charCodeAt(i) === 10) index++;
  }
  return { start, end, index, text: doc.slice(start, end) };
}

function isFenceLine(
  line: string
): { isFence: true; char: '`' | '~'; len: number; info: string } | { isFence: false } {
  const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m) return { isFence: false };
  return {
    isFence: true,
    char: m[1][0] as '`' | '~',
    len: m[1].length,
    info: m[2].trim(),
  };
}

function findEnclosingFenceBlock(
  lines: string[],
  lineIndex: number
): { openIdx: number; closeIdx: number | null; inside: boolean } | null {
  let openIdx: number | null = null;
  let openChar: '`' | '~' | null = null;
  let openLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const f = isFenceLine(lines[i]);
    if (openIdx === null) {
      if (f.isFence) {
        openIdx = i;
        openChar = f.char;
        openLen = f.len;
      }
    } else if (f.isFence && f.char === openChar && f.len >= openLen && f.info === '') {
      const closeIdx = i;
      if (lineIndex >= openIdx && lineIndex <= closeIdx) {
        return { openIdx, closeIdx, inside: true };
      }
      openIdx = null;
      openChar = null;
      openLen = 0;
    }
  }

  if (openIdx !== null && lineIndex >= openIdx) {
    return { openIdx, closeIdx: null, inside: true };
  }
  return null;
}

function isInsideFencedCodeBlock(lines: string[], lineIndex: number): boolean {
  return findEnclosingFenceBlock(lines, lineIndex) !== null;
}

export function isGfmTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = splitGfmTableRow(trimmed);
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

function looksLikeTableRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes('|')) return false;
  return true;
}

export function splitGfmTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let buf = '';
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && i + 1 < trimmed.length) {
      const next = trimmed[i + 1];
      if (next === '|' || next === '\\') {
        buf += next;
        i++;
        continue;
      }
    }
    if (ch === '`') {
      inCode = !inCode;
      buf += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  cells.push(buf.trim());
  return cells;
}

export function parseGfmTableBlock(lines: string[]): ParsedGfmTable | null {
  if (lines.length < 2) return null;
  if (!looksLikeTableRow(lines[0])) return null;
  if (!isGfmTableSeparatorLine(lines[1])) return null;

  const headers = splitGfmTableRow(lines[0]);
  const sepCells = splitGfmTableRow(lines[1]);
  if (headers.length === 0 || sepCells.length === 0) return null;

  const colCount = Math.max(headers.length, sepCells.length);
  while (headers.length < colCount) headers.push('');

  const alignments: GfmTableAlign[] = [];
  for (let i = 0; i < colCount; i++) {
    const raw = (sepCells[i] || '---').trim();
    const startsColon = raw.startsWith(':');
    const endsColon = raw.endsWith(':');
    if (startsColon && endsColon) alignments.push('center');
    else if (endsColon) alignments.push('right');
    else alignments.push('left');
  }

  const rows: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i].trim()) break;
    if (!looksLikeTableRow(lines[i])) return null;
    const cells = splitGfmTableRow(lines[i]);
    while (cells.length < colCount) cells.push('');
    rows.push(cells.slice(0, colCount));
  }

  return { headers, alignments, rows };
}

function isLineInGfmTable(lines: string[], lineIndex: number): boolean {
  if (!looksLikeTableRow(lines[lineIndex] || '')) return false;
  let start = lineIndex;
  while (start > 0 && looksLikeTableRow(lines[start - 1])) start--;
  let end = lineIndex;
  while (end + 1 < lines.length && looksLikeTableRow(lines[end + 1])) end++;
  if (end - start < 1) return false;
  return parseGfmTableBlock(lines.slice(start, end + 1)) !== null;
}

export function getCursorPosition(doc: string, from: number, to: number): CursorPosition {
  const { start, end } = normalizeSelection(doc, from, to);
  let totalLines = 1;
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < doc.length; i++) {
    if (doc.charCodeAt(i) === 10) {
      totalLines++;
      if (i < start) {
        line++;
        lineStart = i + 1;
      }
    }
  }
  const col = start - lineStart + 1;
  const selectedChars = end - start;
  let selectedLines = 1;
  if (selectedChars > 0) {
    const slice = doc.slice(start, end);
    for (let i = 0; i < slice.length; i++) {
      if (slice.charCodeAt(i) === 10) selectedLines++;
    }
    if (slice.endsWith('\n') && selectedLines > 1) selectedLines--;
  }
  return { line, col, totalLines, selectedChars, selectedLines };
}

interface InlineSpanMatch {
  openStart: number;
  contentStart: number;
  contentEnd: number;
  closeEnd: number;
}

function findInlineSpansInLine(line: string, marker: InlineFormatMarker): InlineSpanMatch[] {
  const matches: InlineSpanMatch[] = [];
  if (marker === '`') {
    let i = 0;
    while (i < line.length) {
      if (line[i] === '\\') {
        i += 2;
        continue;
      }
      if (line[i] === '`') {
        let len = 1;
        while (i + len < line.length && line[i + len] === '`') len++;
        if (len === 1) {
          let close = i + 1;
          while (close < line.length) {
            if (line[close] === '`' && line[close - 1] !== '\\' && line[close + 1] !== '`') {
              matches.push({ openStart: i, contentStart: i + 1, contentEnd: close, closeEnd: close + 1 });
              i = close + 1;
              break;
            }
            close++;
          }
          if (close >= line.length) i += len;
        } else {
          i += len;
        }
      } else {
        i++;
      }
    }
    return matches;
  }

  // Mask inline code spans so markers inside `code` aren't treated as formatting
  const masked = line.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));

  if (marker === '~~' || marker === '==') {
    const ch = marker[0];
    let i = 0;
    while (i < masked.length - 1) {
      if (masked[i] === '\\') {
        i += 2;
        continue;
      }
      if (masked[i] === ch && masked[i + 1] === ch && masked[i - 1] !== ch && masked[i + 2] !== ch) {
        let close = i + 2;
        let found = -1;
        while (close < masked.length - 1) {
          if (
            masked[close] === ch &&
            masked[close + 1] === ch &&
            masked[close - 1] !== '\\' &&
            masked[close + 2] !== ch
          ) {
            found = close;
            break;
          }
          close++;
        }
        if (found !== -1) {
          matches.push({ openStart: i, contentStart: i + 2, contentEnd: found, closeEnd: found + 2 });
          i = found + 2;
          continue;
        }
      }
      i++;
    }
    return matches;
  }

  if (marker === '**') {
    let i = 0;
    while (i < masked.length - 1) {
      if (masked[i] === '\\') {
        i += 2;
        continue;
      }
      if (masked[i] === '*' && masked[i + 1] === '*') {
        // Handle both **bold** and ***bold+italic***
        const runStart = i;
        let runLen = 2;
        while (i + runLen < masked.length && masked[i + runLen] === '*') runLen++;
        if (runLen === 2 || runLen === 3) {
          const openStart = runLen === 3 ? runStart + 1 : runStart;
          // Search for closing ** or ***
          let close = runStart + runLen;
          let found = -1;
          while (close < masked.length - 1) {
            if (masked[close] === '\\') {
              close += 2;
              continue;
            }
            if (masked[close] === '*' && masked[close + 1] === '*') {
              let cLen = 2;
              while (close + cLen < masked.length && masked[close + cLen] === '*') cLen++;
              if (cLen >= 2) {
                found = close;
                break;
              }
            }
            close++;
          }
          if (found !== -1) {
            matches.push({
              openStart,
              contentStart: openStart + 2,
              contentEnd: found,
              closeEnd: found + 2,
            });
            i = found + 2;
            continue;
          }
        }
        i += runLen;
        continue;
      }
      i++;
    }
    return matches;
  }

  // marker === '*' (italic: matches single *...* OR outer * of ***...***)
  let i = 0;
  while (i < masked.length) {
    if (masked[i] === '\\') {
      i += 2;
      continue;
    }
    if (masked[i] === '*') {
      let runLen = 1;
      while (i + runLen < masked.length && masked[i + runLen] === '*') runLen++;
      if (runLen === 1 || runLen === 3) {
        const openStart = i;
        let close = i + runLen;
        let found = -1;
        while (close < masked.length) {
          if (masked[close] === '\\') {
            close += 2;
            continue;
          }
          if (masked[close] === '*') {
            let cLen = 1;
            while (close + cLen < masked.length && masked[close + cLen] === '*') cLen++;
            if (cLen === 1) {
              found = close;
              break;
            }
            if (cLen === 3) {
              found = close + 2;
              break;
            }
            close += cLen;
            continue;
          }
          close++;
        }
        if (found !== -1) {
          matches.push({
            openStart,
            contentStart: openStart + 1,
            contentEnd: found,
            closeEnd: found + 1,
          });
          i = found + 1;
          continue;
        }
      }
      i += runLen;
      continue;
    }
    i++;
  }
  return matches;
}

function isSelectionWrappedByLineSpan(
  line: string,
  relStart: number,
  relEnd: number,
  marker: InlineFormatMarker
): InlineSpanMatch | null {
  const spans = findInlineSpansInLine(line, marker);
  for (const span of spans) {
    if (relStart === relEnd) {
      if (relStart >= span.openStart && relStart <= span.closeEnd) return span;
    } else if (relStart >= span.openStart && relEnd <= span.closeEnd) {
      return span;
    }
  }
  return null;
}

function detectLineHeading(line: string): HeadingLevelValue {
  const m = /^(#{1,6})\s/.exec(line);
  if (!m) return 'p';
  return `h${m[1].length}` as HeadingLevelValue;
}

export function detectActiveMarkdownFormats(doc: string, from: number, to: number): ActiveMarkdownFormats {
  const { start, end } = normalizeSelection(doc, from, to);
  const lines = doc.split('\n');
  const lineInfo = getLineInfoAt(doc, start);
  const codeBlock = isInsideFencedCodeBlock(lines, lineInfo.index);

  if (codeBlock) {
    return { ...EMPTY_ACTIVE_FORMATS, codeBlock: true };
  }

  const table = isLineInGfmTable(lines, lineInfo.index);
  const heading = detectLineHeading(lineInfo.text);
  const blockquote = /^\s*>\s?/.test(lineInfo.text);
  const strippedQuote = lineInfo.text.replace(/^\s*(?:>\s?)+/, '');
  const taskList = /^\s*[-*+]\s+\[(?: |x|X)\](?:\s|$)/.test(strippedQuote);
  const bulletList = !taskList && /^\s*[-*+]\s+/.test(strippedQuote);
  const orderedList = /^\s*\d+\.\s+/.test(strippedQuote);

  let bold = false;
  let italic = false;
  let strike = false;
  let highlight = false;
  let code = false;

  const endLineInfo = getLineInfoAt(doc, end);
  if (lineInfo.index === endLineInfo.index) {
    const relStart = start - lineInfo.start;
    const relEnd = end - lineInfo.start;
    code = isSelectionWrappedByLineSpan(lineInfo.text, relStart, relEnd, '`') !== null;
    if (!code) {
      bold = isSelectionWrappedByLineSpan(lineInfo.text, relStart, relEnd, '**') !== null;
      italic = isSelectionWrappedByLineSpan(lineInfo.text, relStart, relEnd, '*') !== null;
      strike = isSelectionWrappedByLineSpan(lineInfo.text, relStart, relEnd, '~~') !== null;
      highlight = isSelectionWrappedByLineSpan(lineInfo.text, relStart, relEnd, '==') !== null;
    }
  }

  return {
    heading,
    bold,
    italic,
    strike,
    highlight,
    code,
    bulletList,
    orderedList,
    taskList,
    blockquote,
    codeBlock: false,
    table,
  };
}

function isExactStarBoundary(str: string, index: number, len: number): boolean {
  if (len === 1) {
    const before = str[index - 1];
    const after = str[index + 1];
    // Allow single * boundary when it's not part of **, OR when it is ***
    if (before !== '*' && after !== '*') return true;
    const leftCount = countStarsLeft(str, index);
    const rightCount = countStarsRight(str, index);
    return leftCount + 1 + rightCount === 3;
  }
  return true;
}

function countStarsLeft(str: string, index: number): number {
  let c = 0;
  for (let i = index - 1; i >= 0 && str[i] === '*'; i--) c++;
  return c;
}

function countStarsRight(str: string, index: number): number {
  let c = 0;
  for (let i = index + 1; i < str.length && str[i] === '*'; i++) c++;
  return c;
}

function hasOuterMarker(doc: string, start: number, end: number, marker: InlineFormatMarker): boolean {
  const mLen = marker.length;
  if (start < mLen || end + mLen > doc.length) return false;
  const before = doc.slice(start - mLen, start);
  const after = doc.slice(end, end + mLen);
  if (before !== marker || after !== marker) return false;

  if (marker === '*') {
    const leftRun = countStarsLeft(doc, start - 1) + 1;
    const rightRun = countStarsRight(doc, end) + 1;
    if (leftRun % 2 === 0 || rightRun % 2 === 0) return false;
  }
  if (marker === '**') {
    const leftRun = countStarsLeft(doc, start - 2) + 2;
    const rightRun = countStarsRight(doc, end + 1) + 2;
    if (leftRun < 2 || rightRun < 2) return false;
  }
  if (marker === '`' && (doc[start - mLen - 1] === '`' || doc[end + mLen] === '`')) {
    return false;
  }
  return true;
}

function hasInnerMarker(selected: string, marker: InlineFormatMarker): boolean {
  const mLen = marker.length;
  if (selected.length < mLen * 2) return false;
  if (!selected.startsWith(marker) || !selected.endsWith(marker)) return false;

  if (marker === '*') {
    const leftRun = countStarsRight(selected, 0) + 1;
    const rightRun = countStarsLeft(selected, selected.length - 1) + 1;
    if (leftRun % 2 === 0 || rightRun % 2 === 0) return false;
    const inner = selected.slice(1, -1);
    if (leftRun === 1 && !inner.length) return true;
    return isExactStarBoundary(selected, 0, 1) && isExactStarBoundary(selected, selected.length - 1, 1);
  }
  if (marker === '**') {
    return true;
  }
  if (marker === '`') {
    if (selected.startsWith('``') || selected.endsWith('``')) return false;
    return !selected.slice(1, -1).includes('`');
  }
  return true;
}

export function toggleInlineFormat(
  doc: string,
  from: number,
  to: number,
  marker: InlineFormatMarker,
  placeholder: string
): TextEditResult {
  const { start, end } = normalizeSelection(doc, from, to);
  const mLen = marker.length;
  const selected = doc.slice(start, end);

  // Case 1: Empty pair surrounding collapsed cursor e.g. **|**
  if (start === end && hasOuterMarker(doc, start, end, marker)) {
    return {
      text: doc.slice(0, start - mLen) + doc.slice(end + mLen),
      selectionStart: start - mLen,
      selectionEnd: start - mLen,
    };
  }

  // Case 2: Selection itself includes surrounding markers e.g. [**text**]
  if (start !== end && hasInnerMarker(selected, marker)) {
    const inner = selected.slice(mLen, selected.length - mLen);
    return {
      text: doc.slice(0, start) + inner + doc.slice(end),
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  // Case 3: Markers immediately outside selection e.g. **[text]**
  if (hasOuterMarker(doc, start, end, marker)) {
    return {
      text: doc.slice(0, start - mLen) + selected + doc.slice(end + mLen),
      selectionStart: start - mLen,
      selectionEnd: end - mLen,
    };
  }

  // Case 4: Collapsed cursor inside an inline formatted span on the same line
  if (start === end) {
    const lineInfo = getLineInfoAt(doc, start);
    const rel = start - lineInfo.start;
    const span = isSelectionWrappedByLineSpan(lineInfo.text, rel, rel, marker);
    if (span) {
      const absOpen = lineInfo.start + span.openStart;
      const absContentStart = lineInfo.start + span.contentStart;
      const absContentEnd = lineInfo.start + span.contentEnd;
      const absCloseEnd = lineInfo.start + span.closeEnd;
      const inner = doc.slice(absContentStart, absContentEnd);
      const nextText = doc.slice(0, absOpen) + inner + doc.slice(absCloseEnd);

      let nextCursor = start - mLen;
      if (rel <= span.contentStart) nextCursor = absOpen;
      else if (rel >= span.contentEnd) nextCursor = absOpen + inner.length;

      return {
        text: nextText,
        selectionStart: nextCursor,
        selectionEnd: nextCursor,
      };
    }
  }

  // Case 5: Wrap selection (or insert placeholder)
  const inner = selected || placeholder;
  return {
    text: doc.slice(0, start) + marker + inner + marker + doc.slice(end),
    selectionStart: start + mLen,
    selectionEnd: start + mLen + inner.length,
  };
}

const LIST_PREFIX_RE = /^(\s*)(?:[-*+]\s+\[(?: |x|X)\]\s+|[-*+]\s+|\d+\.\s+)/;
const TASK_LINE_RE = /^(\s*)[-*+]\s+\[(?: |x|X)\]\s+/;
const BULLET_LINE_RE = /^(\s*)[-*+]\s+(?!\[(?: |x|X)\](?:\s|$))/;
const ORDERED_LINE_RE = /^(\s*)\d+\.\s+/;
const QUOTE_LINE_RE = /^(\s*)>\s?/;

export function toggleLinePrefix(doc: string, from: number, to: number, kind: LinePrefixKind): TextEditResult {
  const { start, end } = normalizeSelection(doc, from, to);
  const { blockStart, blockEnd, lines } = getSelectedLineSpan(doc, start, end);
  const nonEmptyIndices = lines.map((l, i) => (l.trim().length > 0 ? i : -1)).filter((i) => i >= 0);
  const targetIndices = nonEmptyIndices.length > 0 ? nonEmptyIndices : [0];

  const hasTarget = (line: string): boolean => {
    if (kind === 'quote') return QUOTE_LINE_RE.test(line);
    const body = line.replace(/^(\s*)(?:>\s?)+/, '$1');
    if (kind === 'task') return TASK_LINE_RE.test(body);
    if (kind === 'bullet') return BULLET_LINE_RE.test(body);
    return ORDERED_LINE_RE.test(body);
  };

  const allHaveTarget = targetIndices.every((i) => hasTarget(lines[i]));

  let orderedSeq = 1;
  const nextLines = lines.map((line, i) => {
    if (nonEmptyIndices.length > 0 && line.trim().length === 0) return line;

    if (kind === 'quote') {
      if (allHaveTarget) {
        return line.replace(QUOTE_LINE_RE, '$1');
      }
      if (QUOTE_LINE_RE.test(line)) return line;
      const clean = line.replace(/^(#{1,6})\s+/, '');
      return `> ${clean}`;
    }

    // Preserve any leading blockquote markers
    const quoteLeadMatch = /^((?:\s*>\s?)+)/.exec(line);
    const quoteLead = quoteLeadMatch ? quoteLeadMatch[1] : '';
    const rest = quoteLead ? line.slice(quoteLead.length) : line;

    if (allHaveTarget) {
      return quoteLead + rest.replace(LIST_PREFIX_RE, '$1');
    }

    const indentMatch = /^(\s*)/.exec(rest);
    const indent = indentMatch ? indentMatch[1] : '';
    const stripped = rest.replace(LIST_PREFIX_RE, '$1').replace(/^(\s*)#{1,6}\s+/, '$1').slice(indent.length);

    if (kind === 'bullet') return `${quoteLead}${indent}- ${stripped}`;
    if (kind === 'task') return `${quoteLead}${indent}- [ ] ${stripped}`;
    const num = targetIndices.includes(i) ? orderedSeq++ : orderedSeq;
    return `${quoteLead}${indent}${num}. ${stripped}`;
  });

  const updatedBlock = nextLines.join('\n');
  const nextText = doc.slice(0, blockStart) + updatedBlock + doc.slice(blockEnd);

  if (start === end && lines.length === 1) {
    const delta = updatedBlock.length - lines[0].length;
    const nextPos = Math.max(blockStart, start + delta);
    return { text: nextText, selectionStart: nextPos, selectionEnd: nextPos };
  }

  return {
    text: nextText,
    selectionStart: blockStart,
    selectionEnd: blockStart + updatedBlock.length,
  };
}

export function setHeadingLevel(
  doc: string,
  from: number,
  to: number,
  level: HeadingLevelValue
): TextEditResult {
  const { start, end } = normalizeSelection(doc, from, to);
  const { blockStart, blockEnd, lines } = getSelectedLineSpan(doc, start, end);
  const nonEmptyIndices = lines.map((l, i) => (l.trim().length > 0 ? i : -1)).filter((i) => i >= 0);
  const targetIndices = nonEmptyIndices.length > 0 ? nonEmptyIndices : [0];

  const targetLevel: HeadingLevelValue =
    level !== 'p' && targetIndices.every((i) => detectLineHeading(lines[i]) === level) ? 'p' : level;

  const prefix = targetLevel === 'p' ? '' : `${'#'.repeat(Number(targetLevel[1]))} `;
  const nextLines = lines.map((line) => {
    if (nonEmptyIndices.length > 0 && line.trim().length === 0) return line;
    const stripped = line.replace(/^#{1,6}\s+/, '');
    return `${prefix}${stripped}`;
  });

  const updatedBlock = nextLines.join('\n');
  const nextText = doc.slice(0, blockStart) + updatedBlock + doc.slice(blockEnd);

  if (start === end && lines.length === 1) {
    const delta = updatedBlock.length - lines[0].length;
    const nextPos = Math.max(blockStart, start + delta);
    return { text: nextText, selectionStart: nextPos, selectionEnd: nextPos };
  }

  return {
    text: nextText,
    selectionStart: blockStart,
    selectionEnd: blockStart + updatedBlock.length,
  };
}

export function toggleCodeBlock(
  doc: string,
  from: number,
  to: number,
  placeholder = '// 代码内容'
): TextEditResult {
  const { start, end } = normalizeSelection(doc, from, to);
  const lines = doc.split('\n');
  const startLineInfo = getLineInfoAt(doc, start);
  const fenceBlock = findEnclosingFenceBlock(lines, startLineInfo.index);

  // If cursor is inside an existing fenced code block, strip the fence lines
  if (fenceBlock) {
    const startLineOffsets: number[] = [];
    let running = 0;
    for (const ln of lines) {
      startLineOffsets.push(running);
      running += ln.length + 1;
    }

    const innerLines = lines.slice(
      fenceBlock.openIdx + 1,
      fenceBlock.closeIdx !== null ? fenceBlock.closeIdx : lines.length
    );
    const blockStart = startLineOffsets[fenceBlock.openIdx];
    const blockEnd =
      fenceBlock.closeIdx !== null
        ? startLineOffsets[fenceBlock.closeIdx] + lines[fenceBlock.closeIdx].length
        : doc.length;
    const replacement = innerLines.join('\n');
    const nextText = doc.slice(0, blockStart) + replacement + doc.slice(blockEnd);
    return {
      text: nextText,
      selectionStart: blockStart,
      selectionEnd: blockStart + replacement.length,
    };
  }

  const selected = doc.slice(start, end);
  // Selection itself wrapped by fences
  const wrappedMatch = /^```[^\n]*\n([\s\S]*?)\n```$/.exec(selected);
  if (wrappedMatch) {
    const inner = wrappedMatch[1];
    return {
      text: doc.slice(0, start) + inner + doc.slice(end),
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  const inner = selected || placeholder;
  const needLeadNewline = start > 0 && doc[start - 1] !== '\n' ? '\n' : '';
  const needTrailNewline = end < doc.length && doc[end] !== '\n' ? '\n' : '';
  const open = `${needLeadNewline}\`\`\`\n`;
  const close = `\n\`\`\`${needTrailNewline}`;
  const nextText = doc.slice(0, start) + open + inner + close + doc.slice(end);
  const innerStart = start + open.length;
  return {
    text: nextText,
    selectionStart: innerStart,
    selectionEnd: innerStart + inner.length,
  };
}

export function insertBlockSnippet(doc: string, from: number, to: number, blockText: string): TextEditResult {
  const { start, end } = normalizeSelection(doc, from, to);
  const prefixNewline = start > 0 && doc[start - 1] !== '\n' ? '\n' : '';
  const suffixNewline = '\n';
  const insertion = `${prefixNewline}${blockText}${suffixNewline}`;
  const nextPos = start + insertion.length;
  return {
    text: doc.slice(0, start) + insertion + doc.slice(end),
    selectionStart: nextPos,
    selectionEnd: nextPos,
  };
}

export function indentMarkdownLines(
  doc: string,
  from: number,
  to: number,
  direction: 'indent' | 'outdent'
): TextEditResult {
  const { start, end } = normalizeSelection(doc, from, to);
  const isCollapsed = start === end;

  if (isCollapsed && direction === 'indent') {
    const lineInfo = getLineInfoAt(doc, start);
    const isListLine = /^(\s*)(?:[-*+]\s+\[(?: |x|X)\]\s|[-*+]\s|\d+\.\s)/.test(lineInfo.text);
    if (isListLine) {
      const nextText = doc.slice(0, lineInfo.start) + '  ' + doc.slice(lineInfo.start);
      return {
        text: nextText,
        selectionStart: start + 2,
        selectionEnd: start + 2,
      };
    }
    return {
      text: doc.slice(0, start) + '  ' + doc.slice(end),
      selectionStart: start + 2,
      selectionEnd: start + 2,
    };
  }

  const { blockStart, blockEnd, lines } = getSelectedLineSpan(doc, start, end);
  let firstDelta = 0;
  let totalDelta = 0;

  const updatedLines = lines.map((line, idx) => {
    if (direction === 'indent') {
      if (idx === 0) firstDelta = 2;
      totalDelta += 2;
      return `  ${line}`;
    }
    let removed = 0;
    if (line.startsWith('  ')) removed = 2;
    else if (line.startsWith('\t') || line.startsWith(' ')) removed = 1;
    if (idx === 0) firstDelta = -removed;
    totalDelta -= removed;
    return line.slice(removed);
  });

  const updatedBlock = updatedLines.join('\n');
  const nextText = doc.slice(0, blockStart) + updatedBlock + doc.slice(blockEnd);

  if (isCollapsed) {
    const nextPos = Math.max(blockStart, start + firstDelta);
    return { text: nextText, selectionStart: nextPos, selectionEnd: nextPos };
  }

  const nextStart = Math.max(blockStart, start + firstDelta);
  const nextEnd = Math.max(nextStart, end + totalDelta);
  return {
    text: nextText,
    selectionStart: nextStart,
    selectionEnd: nextEnd,
  };
}

export function continueMarkdownListOnEnter(doc: string, pos: number): TextEditResult | null {
  const safe = clampOffset(doc, pos);
  const lineStart = getLineStart(doc, safe);
  const line = doc.slice(lineStart, safe);

  const taskMatch = /^(\s*)([-*+])\s+\[(?: |x|X)\]\s(.*)$/.exec(line);
  if (taskMatch) {
    if (!taskMatch[3].trim()) {
      return {
        text: doc.slice(0, lineStart) + doc.slice(safe),
        selectionStart: lineStart,
        selectionEnd: lineStart,
      };
    }
    const ins = `\n${taskMatch[1]}${taskMatch[2]} [ ] `;
    return {
      text: doc.slice(0, safe) + ins + doc.slice(safe),
      selectionStart: safe + ins.length,
      selectionEnd: safe + ins.length,
    };
  }

  const ulMatch = /^(\s*)([-*+])\s(.*)$/.exec(line);
  if (ulMatch) {
    if (!ulMatch[3].trim()) {
      return {
        text: doc.slice(0, lineStart) + doc.slice(safe),
        selectionStart: lineStart,
        selectionEnd: lineStart,
      };
    }
    const ins = `\n${ulMatch[1]}${ulMatch[2]} `;
    return {
      text: doc.slice(0, safe) + ins + doc.slice(safe),
      selectionStart: safe + ins.length,
      selectionEnd: safe + ins.length,
    };
  }

  const olMatch = /^(\s*)(\d+)\.\s(.*)$/.exec(line);
  if (olMatch) {
    if (!olMatch[3].trim()) {
      return {
        text: doc.slice(0, lineStart) + doc.slice(safe),
        selectionStart: lineStart,
        selectionEnd: lineStart,
      };
    }
    const ins = `\n${olMatch[1]}${Number(olMatch[2]) + 1}. `;
    return {
      text: doc.slice(0, safe) + ins + doc.slice(safe),
      selectionStart: safe + ins.length,
      selectionEnd: safe + ins.length,
    };
  }

  const quoteMatch = /^(\s*>\s?)(.*)$/.exec(line);
  if (quoteMatch) {
    if (!quoteMatch[2].trim()) {
      return {
        text: doc.slice(0, lineStart) + doc.slice(safe),
        selectionStart: lineStart,
        selectionEnd: lineStart,
      };
    }
    const ins = `\n${quoteMatch[1]}`;
    return {
      text: doc.slice(0, safe) + ins + doc.slice(safe),
      selectionStart: safe + ins.length,
      selectionEnd: safe + ins.length,
    };
  }

  return null;
}

const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function isSafeLinkUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('https://') || lower.startsWith('http://') || lower.startsWith('mailto:')) {
    return true;
  }
  // Allow relative local file paths without a URI scheme; reject javascript:, vbscript:, data:, etc.
  return !URL_SCHEME_RE.test(trimmed);
}

export function isSafeImageUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('https://') || lower.startsWith('http://') || lower.startsWith('crystal-asset://')) {
    return true;
  }
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|avif|svg\+xml);base64,/i.test(trimmed)) {
    return true;
  }
  // Allow relative local asset paths (e.g. assets/foo.png) without a URI scheme
  return !URL_SCHEME_RE.test(trimmed);
}

function classifyUrlTarget(url: string, label: string, from: number, to: number): MarkdownLinkTarget | null {
  const cleanUrl = url.trim();
  if (!isSafeLinkUrl(cleanUrl)) return null;
  if (cleanUrl.startsWith('#crystal-wiki-')) {
    return {
      kind: 'wiki',
      target: cleanUrl.slice('#crystal-wiki-'.length),
      label,
      from,
      to,
    };
  }
  if (cleanUrl.startsWith('#')) {
    return {
      kind: 'anchor',
      target: cleanUrl.slice(1),
      label,
      from,
      to,
    };
  }
  if (/^(https?:|mailto:)/i.test(cleanUrl)) {
    return {
      kind: 'external',
      target: cleanUrl,
      label,
      from,
      to,
    };
  }
  return {
    kind: 'file',
    target: cleanUrl,
    label,
    from,
    to,
  };
}

export function findLinkTargetAtOffset(doc: string, offset: number): MarkdownLinkTarget | null {
  const safe = clampOffset(doc, offset);
  const lineInfo = getLineInfoAt(doc, safe);
  const line = lineInfo.text;
  const rel = safe - lineInfo.start;

  // 1. CrystalMD Wiki links: [[target|label]] or [[target]]
  const wikiRe = /\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wikiRe.exec(line)) !== null) {
    const mStart = m.index;
    const mEnd = m.index + m[0].length;
    if (rel >= mStart && rel <= mEnd) {
      const target = m[1].trim();
      const label = (m[2] ?? m[1]).trim();
      if (target) {
        return {
          kind: 'wiki',
          target,
          label,
          from: lineInfo.start + mStart,
          to: lineInfo.start + mEnd,
        };
      }
    }
  }

  // 2. Markdown links: [text](url) (excluding images ![alt](url))
  const mdLinkRe = /(!?)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  while ((m = mdLinkRe.exec(line)) !== null) {
    if (m[1] === '!') continue;
    const mStart = m.index;
    const mEnd = m.index + m[0].length;
    if (rel >= mStart && rel <= mEnd) {
      return classifyUrlTarget(m[3], m[2], lineInfo.start + mStart, lineInfo.start + mEnd);
    }
  }

  // 3. Bare URLs: https://... or http://...
  const bareUrlRe = /https?:\/\/[^\s<>()]+/g;
  while ((m = bareUrlRe.exec(line)) !== null) {
    let url = m[0];
    while (/[.,;:!?'"\]]$/.test(url)) url = url.slice(0, -1);
    const mStart = m.index;
    const mEnd = m.index + url.length;
    if (rel >= mStart && rel <= mEnd) {
      return classifyUrlTarget(url, url, lineInfo.start + mStart, lineInfo.start + mEnd);
    }
  }

  return null;
}

export function escapeHtmlText(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderSafeInlineMarkdownHtml(raw: string): string {
  const placeholders: string[] = [];
  const stash = (html: string): string => {
    const token = `\u0000CM${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  let out = String(raw ?? '');

  // Inline code first (escape content strictly)
  out = out.replace(/`([^`\n]+)`/g, (_m, code) => stash(`<code>${escapeHtmlText(code)}</code>`));

  // CrystalMD Wiki links: [[target|label]] or [[target]]
  out = out.replace(/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/g, (_m, target, label) => {
    const cleanTarget = escapeHtmlText(String(target).trim());
    const cleanLabel = escapeHtmlText(String(label ?? target).trim());
    return stash(
      `<a href="#crystal-wiki-${cleanTarget}" data-wiki-target="${cleanTarget}" class="cm-md-wikilink">${cleanLabel}</a>`
    );
  });

  // Markdown links
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) => {
    const cleanUrl = String(url).trim();
    const cleanLabel = escapeHtmlText(String(label));
    if (!isSafeLinkUrl(cleanUrl)) return cleanLabel;
    if (cleanUrl.startsWith('#crystal-wiki-')) {
      const target = escapeHtmlText(cleanUrl.slice('#crystal-wiki-'.length));
      return stash(
        `<a href="#crystal-wiki-${target}" data-wiki-target="${target}" class="cm-md-wikilink">${cleanLabel}</a>`
      );
    }
    if (cleanUrl.startsWith('#')) {
      return stash(`<a href="${escapeHtmlText(cleanUrl)}" class="cm-md-link">${cleanLabel}</a>`);
    }
    if (/^(https?:|mailto:)/i.test(cleanUrl)) {
      return stash(
        `<a href="${escapeHtmlText(cleanUrl)}" target="_blank" rel="noopener noreferrer" class="cm-md-link">${cleanLabel}</a>`
      );
    }
    return stash(
      `<a href="${escapeHtmlText(cleanUrl)}" data-local-file="${escapeHtmlText(cleanUrl)}" class="cm-md-link">${cleanLabel}</a>`
    );
  });

  // Escape remaining plain text
  out = escapeHtmlText(out);

  // Inline emphasis / strike / highlight
  out = out.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  out = out.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');

  // Restore placeholders
  out = out.replace(/\u0000CM(\d+)\u0000/g, (_m, idx) => placeholders[Number(idx)] ?? '');

  return out;
}

export type FormatPainterListType = 'none' | 'bullet' | 'ordered' | 'task';

export interface FormatPainterSnapshot {
  heading: HeadingLevelValue;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  highlight: boolean;
  code: boolean;
  listType: FormatPainterListType;
  blockquote: boolean;
  codeBlock: boolean;
}

export type CaptureFormatResult =
  | { ok: true; snapshot: FormatPainterSnapshot }
  | { ok: false; reason: 'no_selection' | 'no_format' };

export const EMPTY_FORMAT_PAINTER_SNAPSHOT: FormatPainterSnapshot = {
  heading: 'p',
  bold: false,
  italic: false,
  strike: false,
  highlight: false,
  code: false,
  listType: 'none',
  blockquote: false,
  codeBlock: false,
};

export function hasBlockFormat(snapshot: FormatPainterSnapshot): boolean {
  return (
    snapshot.heading !== 'p' ||
    snapshot.listType !== 'none' ||
    snapshot.blockquote ||
    snapshot.codeBlock
  );
}

export function hasInlineFormat(snapshot: FormatPainterSnapshot): boolean {
  return (
    snapshot.bold ||
    snapshot.italic ||
    snapshot.strike ||
    snapshot.highlight ||
    snapshot.code
  );
}

export function hasAnyPaintableFormat(snapshot: FormatPainterSnapshot): boolean {
  return hasBlockFormat(snapshot) || hasInlineFormat(snapshot);
}

const HEADING_LABEL_MAP: Record<Exclude<HeadingLevelValue, 'p'>, string> = {
  h1: 'H1 一级标题',
  h2: 'H2 二级标题',
  h3: 'H3 三级标题',
  h4: 'H4 四级标题',
  h5: 'H5 五级标题',
  h6: 'H6 六级标题',
};

export function describeFormatPainterSnapshot(snapshot: FormatPainterSnapshot): string {
  const parts: string[] = [];
  if (snapshot.codeBlock) {
    parts.push('代码块');
    return parts.join(' + ');
  }
  if (snapshot.heading !== 'p') {
    parts.push(HEADING_LABEL_MAP[snapshot.heading]);
  }
  if (snapshot.blockquote) parts.push('引用块');
  if (snapshot.listType === 'task') parts.push('待办列表');
  else if (snapshot.listType === 'bullet') parts.push('无序列表');
  else if (snapshot.listType === 'ordered') parts.push('有序列表');
  if (snapshot.code) parts.push('行内代码');
  else {
    if (snapshot.bold) parts.push('加粗');
    if (snapshot.italic) parts.push('斜体');
    if (snapshot.strike) parts.push('删除线');
    if (snapshot.highlight) parts.push('高亮');
  }
  return parts.join(' + ');
}

const LEADING_BLOCK_PREFIX_RE =
  /^(\s*(?:>\s?)*(?:\s*(?:[-*+]\s+\[(?: |x|X)\]\s+|[-*+]\s+|\d+\.\s+)|#{1,6}\s+)?)/;

function detectLineListType(line: string): FormatPainterListType {
  const strippedQuote = line.replace(/^\s*(?:>\s?)+/, '');
  if (/^\s*[-*+]\s+\[(?: |x|X)\](?:\s|$)/.test(strippedQuote)) return 'task';
  if (/^\s*[-*+]\s+/.test(strippedQuote)) return 'bullet';
  if (/^\s*\d+\.\s+/.test(strippedQuote)) return 'ordered';
  return 'none';
}

export function extractFormatPainterSnapshot(
  doc: string,
  from: number,
  to: number
): CaptureFormatResult {
  const { start, end } = normalizeSelection(doc, from, to);
  if (start === end) {
    return { ok: false, reason: 'no_selection' };
  }

  const lines = doc.split('\n');
  const lineOffsets: number[] = [];
  let running = 0;
  for (const ln of lines) {
    lineOffsets.push(running);
    running += ln.length + 1;
  }

  const startLineInfo = getLineInfoAt(doc, start);
  const effectiveEnd = end > start && doc[end - 1] === '\n' ? end - 1 : end;
  const endLineInfo = getLineInfoAt(doc, effectiveEnd);

  // Choose first non-empty line covered by selection (fallback to start line)
  let targetLineIdx = startLineInfo.index;
  for (let idx = startLineInfo.index; idx <= endLineInfo.index; idx++) {
    if (lines[idx].trim().length > 0) {
      targetLineIdx = idx;
      break;
    }
  }

  if (isInsideFencedCodeBlock(lines, targetLineIdx)) {
    return {
      ok: true,
      snapshot: { ...EMPTY_FORMAT_PAINTER_SNAPSHOT, codeBlock: true },
    };
  }

  const lineText = lines[targetLineIdx];
  const lineStart = lineOffsets[targetLineIdx];
  const lineEnd = lineStart + lineText.length;

  const heading = detectLineHeading(lineText);
  const blockquote = /^\s*>\s?/.test(lineText);
  const listType = detectLineListType(lineText);

  let relStart = Math.max(0, start - lineStart);
  let relEnd = Math.min(lineText.length, Math.max(relStart, end > lineEnd ? lineText.length : end - lineStart));

  // Trim leading/trailing whitespace within the selected line segment
  while (relStart < relEnd && /\s/.test(lineText[relStart])) relStart++;
  while (relEnd > relStart && /\s/.test(lineText[relEnd - 1])) relEnd--;

  // Advance past leading block prefix if selection starts inside it
  const blockPrefixMatch = LEADING_BLOCK_PREFIX_RE.exec(lineText);
  const blockPrefixLen = blockPrefixMatch ? blockPrefixMatch[1].length : 0;
  if (relStart < blockPrefixLen) {
    relStart = blockPrefixLen;
    while (relStart < relEnd && /\s/.test(lineText[relStart])) relStart++;
  }

  let bold = false;
  let italic = false;
  let strike = false;
  let highlight = false;
  let code = false;

  if (relStart < relEnd) {
    // Skip leading inline syntax tokens so selecting `***bolditalic***` samples an inner character
    let samplePos = relStart;
    while (samplePos < relEnd && /[*~=`]/.test(lineText[samplePos])) {
      samplePos++;
    }
    if (samplePos >= relEnd) samplePos = relStart;

    code = isSelectionWrappedByLineSpan(lineText, samplePos, samplePos, '`') !== null;
    if (!code) {
      bold = isSelectionWrappedByLineSpan(lineText, samplePos, samplePos, '**') !== null;
      italic = isSelectionWrappedByLineSpan(lineText, samplePos, samplePos, '*') !== null;
      strike = isSelectionWrappedByLineSpan(lineText, samplePos, samplePos, '~~') !== null;
      highlight = isSelectionWrappedByLineSpan(lineText, samplePos, samplePos, '==') !== null;
    }
  }

  const snapshot: FormatPainterSnapshot = {
    heading,
    bold,
    italic,
    strike,
    highlight,
    code,
    listType,
    blockquote,
    codeBlock: false,
  };

  if (!hasAnyPaintableFormat(snapshot)) {
    return { ok: false, reason: 'no_format' };
  }

  return { ok: true, snapshot };
}

export function stripInlineFormattingMarkers(text: string): string {
  const placeholders: string[] = [];
  const stash = (raw: string): string => {
    const token = `\u0000FP${placeholders.length}\u0000`;
    placeholders.push(raw);
    return token;
  };

  let out = String(text ?? '');

  // Preserve CrystalMD wiki links, images, and markdown links
  out = out.replace(/\[\[[^\]]+\]\]/g, (m) => stash(m));
  out = out.replace(/!?\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\)/g, (m) => stash(m));

  for (let pass = 0; pass < 5; pass++) {
    const prev = out;
    out = out
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/==([^=\n]+)==/g, '$1')
      .replace(/~~([^~\n]+)~~/g, '$1')
      .replace(/\*\*\*([^*\n]+)\*\*\*/g, '$1')
      .replace(/(?<!\*)\*\*([^*\n]+)\*\*(?!\*)/g, '$1')
      .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1');
    if (out === prev) break;
  }

  out = out.replace(/\u0000FP(\d+)\u0000/g, (_m, idx) => placeholders[Number(idx)] ?? '');
  return out;
}

export function wrapWithInlineFormatSnapshot(
  text: string,
  snapshot: FormatPainterSnapshot
): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  const lead = match ? match[1] : '';
  const core = match ? match[2] : text;
  const trail = match ? match[3] : '';
  if (!core) return text;

  let out = stripInlineFormattingMarkers(core);
  if (!hasInlineFormat(snapshot)) {
    return `${lead}${out}${trail}`;
  }

  if (snapshot.code) {
    return `${lead}\`${out}\`${trail}`;
  }

  if (snapshot.bold && snapshot.italic) {
    out = `***${out}***`;
  } else if (snapshot.bold) {
    out = `**${out}**`;
  } else if (snapshot.italic) {
    out = `*${out}*`;
  }

  if (snapshot.strike) {
    out = `~~${out}~~`;
  }
  if (snapshot.highlight) {
    out = `==${out}==`;
  }

  return `${lead}${out}${trail}`;
}

function expandSelectionAcrossOuterInlineMarkers(
  doc: string,
  start: number,
  end: number
): { start: number; end: number } {
  let s = start;
  let e = end;
  const lineStart = getLineStart(doc, s);
  const lineEnd = getLineEnd(doc, e);

  for (let pass = 0; pass < 5; pass++) {
    let expanded = false;
    // Check symmetric 2-char and 1-char markers using outer boundary logic
    const markers: InlineFormatMarker[] = ['~~', '==', '**', '*', '`'];
    for (const m of markers) {
      const mLen = m.length;
      if (s - mLen >= lineStart && e + mLen <= lineEnd && hasOuterMarker(doc, s, e, m)) {
        s -= mLen;
        e += mLen;
        expanded = true;
        break;
      }
    }
    if (!expanded) break;
  }

  return { start: s, end: e };
}

export function applyFormatPainterSnapshot(
  doc: string,
  from: number,
  to: number,
  snapshot: FormatPainterSnapshot
): TextEditResult {
  const { start, end } = normalizeSelection(doc, from, to);
  if (!hasAnyPaintableFormat(snapshot)) {
    return { text: doc, selectionStart: start, selectionEnd: end };
  }

  // Case 1: Code block snapshot
  if (snapshot.codeBlock) {
    const lines = doc.split('\n');
    const startLineInfo = getLineInfoAt(doc, start);
    if (isInsideFencedCodeBlock(lines, startLineInfo.index)) {
      return { text: doc, selectionStart: start, selectionEnd: end };
    }
    const { blockStart, blockEnd, lines: spanLines } = getSelectedLineSpan(doc, start, end);
    const wrapped = `\`\`\`\n${spanLines.join('\n')}\n\`\`\``;
    const nextText = doc.slice(0, blockStart) + wrapped + doc.slice(blockEnd);
    return {
      text: nextText,
      selectionStart: blockStart + 4,
      selectionEnd: blockStart + wrapped.length - 4,
    };
  }

  // Case 2: Block-level format snapshot (heading, list, quote, possibly combined with inline)
  if (hasBlockFormat(snapshot)) {
    const { blockStart, blockEnd, lines: spanLines } = getSelectedLineSpan(doc, start, end);
    const nonEmptyIndices = spanLines
      .map((l, i) => (l.trim().length > 0 ? i : -1))
      .filter((i) => i >= 0);

    let orderedSeq = 1;
    const nextLines = spanLines.map((line, idx) => {
      if (nonEmptyIndices.length > 0 && line.trim().length === 0) return line;

      // Strip existing quote, list, and heading prefixes cleanly
      let body = line.replace(/^\s*(?:>\s?)+/, '');
      body = body.replace(LIST_PREFIX_RE, '');
      body = body.replace(/^\s*#{1,6}\s+/, '');
      body = body.trimStart();

      const formattedBody = hasInlineFormat(snapshot)
        ? wrapWithInlineFormatSnapshot(body, snapshot)
        : stripInlineFormattingMarkers(body);

      const quotePrefix = snapshot.blockquote ? '> ' : '';
      let listPrefix = '';
      if (snapshot.listType === 'task') listPrefix = '- [ ] ';
      else if (snapshot.listType === 'bullet') listPrefix = '- ';
      else if (snapshot.listType === 'ordered') {
        const num = nonEmptyIndices.length === 0 || nonEmptyIndices.includes(idx) ? orderedSeq++ : orderedSeq;
        listPrefix = `${num}. `;
      }
      const headingPrefix =
        snapshot.listType === 'none' && snapshot.heading !== 'p'
          ? `${'#'.repeat(Number(snapshot.heading[1]))} `
          : '';

      return `${quotePrefix}${listPrefix}${headingPrefix}${formattedBody}`;
    });

    const updatedBlock = nextLines.join('\n');
    const nextText = doc.slice(0, blockStart) + updatedBlock + doc.slice(blockEnd);

    if (start === end && spanLines.length === 1) {
      const nextPos = Math.min(blockStart + updatedBlock.length, Math.max(blockStart, start + (updatedBlock.length - spanLines[0].length)));
      return { text: nextText, selectionStart: nextPos, selectionEnd: nextPos };
    }

    return {
      text: nextText,
      selectionStart: blockStart,
      selectionEnd: blockStart + updatedBlock.length,
    };
  }

  // Case 3: Pure inline format snapshot
  if (start === end) {
    return { text: doc, selectionStart: start, selectionEnd: end };
  }

  const startLineInfo = getLineInfoAt(doc, start);
  const endLineInfo = getLineInfoAt(doc, end);

  if (startLineInfo.index === endLineInfo.index) {
    const expanded = expandSelectionAcrossOuterInlineMarkers(doc, start, end);
    const segment = doc.slice(expanded.start, expanded.end);
    const prefixMatch = expanded.start === startLineInfo.start ? LEADING_BLOCK_PREFIX_RE.exec(segment) : null;
    const prefix = prefixMatch ? prefixMatch[1] : '';
    const rest = prefix ? segment.slice(prefix.length) : segment;
    const replacement = prefix + wrapWithInlineFormatSnapshot(rest, snapshot);
    const nextText = doc.slice(0, expanded.start) + replacement + doc.slice(expanded.end);
    return {
      text: nextText,
      selectionStart: expanded.start,
      selectionEnd: expanded.start + replacement.length,
    };
  }

  // Multi-line pure inline selection: preserve leading block prefix on each line
  const selectedSlice = doc.slice(start, end);
  const sliceLines = selectedSlice.split('\n');
  const nextLines = sliceLines.map((seg, idx) => {
    if (!seg.trim()) return seg;
    const isLineStart = idx > 0 || start === startLineInfo.start;
    const prefixMatch = isLineStart ? LEADING_BLOCK_PREFIX_RE.exec(seg) : null;
    const prefix = prefixMatch ? prefixMatch[1] : '';
    const rest = prefix ? seg.slice(prefix.length) : seg;
    return prefix + wrapWithInlineFormatSnapshot(rest, snapshot);
  });
  const replacement = nextLines.join('\n');
  const nextText = doc.slice(0, start) + replacement + doc.slice(end);
  return {
    text: nextText,
    selectionStart: start,
    selectionEnd: start + replacement.length,
  };
}
