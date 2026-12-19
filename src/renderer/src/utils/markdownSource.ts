export interface InlineToken {
  from: number;
  to: number;
  className: string;
}

export interface SourceLineAnalysis {
  lineIndex: number;
  blockClass: string;
  headingLevel: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  inCodeFence: boolean;
  fenceRole: 'none' | 'start' | 'body' | 'end';
  blockquoteDepth: number;
  listKind: 'none' | 'bullet' | 'ordered' | 'task-unchecked' | 'task-checked';
  tokens: InlineToken[];
}

export interface TextEditResult {
  content: string;
  start: number;
  end: number;
}

export interface SourceFormatState {
  heading: 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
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
  line: number; // 1-based
  col: number; // 1-based
}

export interface SourceLinkMatch {
  kind: 'wiki' | 'url' | 'file';
  target: string;
}

const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;
const TABLE_SEP_TRAILING_PIPE_RE = /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/;
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})([^\r\n]*)$/;
const ATX_HEADING_RE = /^(#{1,6})(\s+|$)/;
const BLOCKQUOTE_RE = /^(\s*(?:>\s?)+)/;
const TASK_RE = /^(\s*)([-*+]\s+\[([ xX])\])(\s|$)/;
const BULLET_RE = /^(\s*)([-*+])(\s+)/;
const ORDERED_RE = /^(\s*)(\d+\.)(\s+)/;

function isTableSeparatorLine(line: string): boolean {
  if (!line.includes('|')) return false;
  return TABLE_SEP_RE.test(line) || TABLE_SEP_TRAILING_PIPE_RE.test(line);
}

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[A-Za-z0-9_]/.test(ch);
}

function isWhitespace(ch: string | undefined): boolean {
  if (!ch) return true;
  return /\s/.test(ch);
}

function pushToken(tokens: InlineToken[], from: number, to: number, className: string): void {
  if (to > from && className) {
    tokens.push({ from, to, className });
  }
}

/**
 * Find the closing delimiter for `*` / `_` / `~` / `=` inline formatting on the same line.
 * Returns the index where the closing delimiter starts, or -1 if unmatched.
 */
function findClosingDelimiter(
  text: string,
  from: number,
  delim: string,
  requireWordBoundary: boolean,
  forbidInnerEdgeSpace: boolean
): number {
  const len = delim.length;
  if (from >= text.length) return -1;
  if (forbidInnerEdgeSpace && isWhitespace(text[from])) return -1;

  for (let i = from; i <= text.length - len; i++) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i++;
      continue;
    }
    if (!text.startsWith(delim, i)) continue;
    // Skip longer runs for single-char delimiter (e.g. don't match first `*` of `**` when closing `*`)
    if (len === 1 && text[i + 1] === delim) {
      // Skip the entire run
      while (i + 1 < text.length && text[i + 1] === delim) i++;
      continue;
    }
    if (len === 2 && text[i + 2] === delim[0]) {
      // For `**` inside `***`, allow only if caller is not `**`? Actually skip 3-char run for `**`
      let runEnd = i + 2;
      while (runEnd < text.length && text[runEnd] === delim[0]) runEnd++;
      if (runEnd - i > 2) {
        i = runEnd - 1;
        continue;
      }
    }
    if (i === from) continue;
    if (forbidInnerEdgeSpace && isWhitespace(text[i - 1])) continue;
    if (requireWordBoundary && isWordChar(text[i + len])) continue;
    return i;
  }
  return -1;
}

/**
 * Tokenize inline Markdown syntax in `line[startCol..endCol)` into styled token spans.
 * Protects inline code spans so syntax markers inside backticks are not parsed as formatting.
 */
export function tokenizeInlineMarkdown(
  line: string,
  startCol = 0,
  endCol = line.length,
  extraClass = ''
): InlineToken[] {
  const tokens: InlineToken[] = [];
  const merge = (cls: string) => (extraClass ? `${extraClass} ${cls}` : cls);
  let i = startCol;

  while (i < endCol) {
    const ch = line[i];

    // Escaped character
    if (ch === '\\' && i + 1 < endCol) {
      i += 2;
      continue;
    }

    // 1. Inline code span (`+ ... `+)
    if (ch === '`') {
      let tickEnd = i;
      while (tickEnd < endCol && line[tickEnd] === '`') tickEnd++;
      const tickCount = tickEnd - i;
      const tickStr = '`'.repeat(tickCount);
      let search = tickEnd;
      let closeIdx = -1;
      while (search < endCol) {
        const found = line.indexOf(tickStr, search);
        if (found === -1 || found >= endCol) break;
        // Make sure closing backtick run has exact length
        let runEnd = found + tickCount;
        while (runEnd < endCol && line[runEnd] === '`') runEnd++;
        if (runEnd - found === tickCount) {
          closeIdx = found;
          break;
        }
        search = runEnd;
      }
      if (closeIdx !== -1 && closeIdx > tickEnd) {
        pushToken(tokens, i, tickEnd, merge('lj-src-syntax lj-src-code-mark'));
        pushToken(tokens, tickEnd, closeIdx, merge('lj-src-inline-code'));
        pushToken(tokens, closeIdx, closeIdx + tickCount, merge('lj-src-syntax lj-src-code-mark'));
        i = closeIdx + tickCount;
        continue;
      }
      i = tickEnd;
      continue;
    }

    // 2. Image: ![alt](src)
    if (ch === '!' && line[i + 1] === '[') {
      const closeBracket = line.indexOf(']', i + 2);
      if (closeBracket !== -1 && closeBracket < endCol && line[closeBracket + 1] === '(') {
        const closeParen = line.indexOf(')', closeBracket + 2);
        if (closeParen !== -1 && closeParen < endCol) {
          pushToken(tokens, i, i + 2, merge('lj-src-syntax'));
          pushToken(tokens, i + 2, closeBracket, merge('lj-src-image-alt'));
          pushToken(tokens, closeBracket, closeBracket + 2, merge('lj-src-syntax'));
          pushToken(tokens, closeBracket + 2, closeParen, merge('lj-src-link-url'));
          pushToken(tokens, closeParen, closeParen + 1, merge('lj-src-syntax'));
          i = closeParen + 1;
          continue;
        }
      }
    }

    // 3. WikiLink: [[target|label]] or [[target]]
    if (ch === '[' && line[i + 1] === '[') {
      const closeIdx = line.indexOf(']]', i + 2);
      if (closeIdx !== -1 && closeIdx + 2 <= endCol && closeIdx > i + 2) {
        const pipeIdx = line.indexOf('|', i + 2);
        pushToken(tokens, i, i + 2, merge('lj-src-syntax'));
        if (pipeIdx !== -1 && pipeIdx < closeIdx) {
          pushToken(tokens, i + 2, pipeIdx, merge('lj-src-wikilink lj-src-wikilink-target'));
          pushToken(tokens, pipeIdx, pipeIdx + 1, merge('lj-src-syntax'));
          pushToken(tokens, pipeIdx + 1, closeIdx, merge('lj-src-wikilink'));
        } else {
          pushToken(tokens, i + 2, closeIdx, merge('lj-src-wikilink'));
        }
        pushToken(tokens, closeIdx, closeIdx + 2, merge('lj-src-syntax'));
        i = closeIdx + 2;
        continue;
      }
    }

    // 4. Link: [label](url)
    if (ch === '[' && line[i + 1] !== '[') {
      const closeBracket = line.indexOf(']', i + 1);
      if (
        closeBracket !== -1 &&
        closeBracket < endCol &&
        closeBracket > i + 1 &&
        line[closeBracket + 1] === '('
      ) {
        const closeParen = line.indexOf(')', closeBracket + 2);
        if (closeParen !== -1 && closeParen < endCol) {
          pushToken(tokens, i, i + 1, merge('lj-src-syntax'));
          pushToken(tokens, i + 1, closeBracket, merge('lj-src-link-text'));
          pushToken(tokens, closeBracket, closeBracket + 2, merge('lj-src-syntax'));
          pushToken(tokens, closeBracket + 2, closeParen, merge('lj-src-link-url'));
          pushToken(tokens, closeParen, closeParen + 1, merge('lj-src-syntax'));
          i = closeParen + 1;
          continue;
        }
      }
    }

    // 5. Bold + Italic: ***...*** or ___...___
    const slice = line.slice(0, endCol);
    if ((ch === '*' && slice.startsWith('***', i)) || (ch === '_' && slice.startsWith('___', i))) {
      const delim = ch.repeat(3);
      const requireBoundary = ch === '_';
      if (!requireBoundary || !isWordChar(line[i - 1])) {
        const closeIdx = findClosingDelimiter(slice, i + 3, delim, requireBoundary, true);
        if (closeIdx !== -1) {
          pushToken(tokens, i, i + 3, merge('lj-src-syntax'));
          pushToken(tokens, i + 3, closeIdx, merge('lj-src-bold-italic'));
          pushToken(tokens, closeIdx, closeIdx + 3, merge('lj-src-syntax'));
          i = closeIdx + 3;
          continue;
        }
      }
    }

    // 6. Bold: **...** or __...__
    if ((ch === '*' && slice.startsWith('**', i)) || (ch === '_' && slice.startsWith('__', i))) {
      const delim = ch.repeat(2);
      const requireBoundary = ch === '_';
      if (!requireBoundary || !isWordChar(line[i - 1])) {
        const closeIdx = findClosingDelimiter(slice, i + 2, delim, requireBoundary, true);
        if (closeIdx !== -1) {
          pushToken(tokens, i, i + 2, merge('lj-src-syntax'));
          const innerTokens = tokenizeInlineMarkdown(line, i + 2, closeIdx, merge('lj-src-bold'));
          if (innerTokens.length === 0) {
            pushToken(tokens, i + 2, closeIdx, merge('lj-src-bold'));
          } else {
            // Fill gaps between nested tokens with bold
            let cursor = i + 2;
            for (const tok of innerTokens) {
              if (tok.from > cursor) pushToken(tokens, cursor, tok.from, merge('lj-src-bold'));
              tokens.push(tok);
              cursor = Math.max(cursor, tok.to);
            }
            if (cursor < closeIdx) pushToken(tokens, cursor, closeIdx, merge('lj-src-bold'));
          }
          pushToken(tokens, closeIdx, closeIdx + 2, merge('lj-src-syntax'));
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // 7. Strikethrough: ~~...~~
    if (ch === '~' && slice.startsWith('~~', i)) {
      const closeIdx = findClosingDelimiter(slice, i + 2, '~~', false, true);
      if (closeIdx !== -1) {
        pushToken(tokens, i, i + 2, merge('lj-src-syntax'));
        pushToken(tokens, i + 2, closeIdx, merge('lj-src-strike'));
        pushToken(tokens, closeIdx, closeIdx + 2, merge('lj-src-syntax'));
        i = closeIdx + 2;
        continue;
      }
    }

    // 8. Highlight: ==...==
    if (ch === '=' && slice.startsWith('==', i)) {
      const closeIdx = findClosingDelimiter(slice, i + 2, '==', false, true);
      if (closeIdx !== -1) {
        pushToken(tokens, i, i + 2, merge('lj-src-syntax'));
        pushToken(tokens, i + 2, closeIdx, merge('lj-src-highlight'));
        pushToken(tokens, closeIdx, closeIdx + 2, merge('lj-src-syntax'));
        i = closeIdx + 2;
        continue;
      }
    }

    // 9. Italic: *...* or _..._ (strict boundary guard for `_` so snake_case is untouched)
    if (ch === '*' || ch === '_') {
      const requireBoundary = ch === '_';
      const prev = line[i - 1];
      const next = line[i + 1];
      const validOpen =
        next !== ch &&
        !isWhitespace(next) &&
        (!requireBoundary || !isWordChar(prev));
      if (validOpen) {
        const closeIdx = findClosingDelimiter(slice, i + 1, ch, requireBoundary, true);
        if (closeIdx !== -1) {
          pushToken(tokens, i, i + 1, merge('lj-src-syntax'));
          pushToken(tokens, i + 1, closeIdx, merge('lj-src-italic'));
          pushToken(tokens, closeIdx, closeIdx + 1, merge('lj-src-syntax'));
          i = closeIdx + 1;
          continue;
        }
      }
    }

    // 10. Bare URL: https://... or http://...
    if (
      (ch === 'h' || ch === 'H') &&
      /^https?:\/\/[^\s<>)\]]+/i.test(slice.slice(i))
    ) {
      const m = /^https?:\/\/[^\s<>)\]]+/i.exec(slice.slice(i));
      if (m) {
        const url = m[0].replace(/[.,;:!?]+$/, '');
        if (url.length > 8) {
          pushToken(tokens, i, i + url.length, merge('lj-src-link-text'));
          i += url.length;
          continue;
        }
      }
    }

    i++;
  }

  return tokens;
}

/**
 * Analyze every line of a Markdown document for in-place live styling.
 */
export function analyzeMarkdownSource(lines: string[]): SourceLineAnalysis[] {
  const results: SourceLineAnalysis[] = new Array(lines.length);
  let activeFence: { char: string; length: number } | null = null;
  let inTable = false;

  // First pass: track fenced code blocks and classify lines
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const tokens: InlineToken[] = [];
    const blockClasses: string[] = [];

    if (activeFence) {
      const closeRe = new RegExp(`^\\s{0,3}${activeFence.char}{${activeFence.length},}\\s*$`);
      if (closeRe.test(line)) {
        blockClasses.push('lj-src-codeblock', 'lj-src-codeblock-end');
        pushToken(tokens, 0, line.length, 'lj-src-syntax lj-src-fence-mark');
        results[i] = {
          lineIndex: i,
          blockClass: blockClasses.join(' '),
          headingLevel: 0,
          inCodeFence: true,
          fenceRole: 'end',
          blockquoteDepth: 0,
          listKind: 'none',
          tokens,
        };
        activeFence = null;
      } else {
        blockClasses.push('lj-src-codeblock');
        results[i] = {
          lineIndex: i,
          blockClass: blockClasses.join(' '),
          headingLevel: 0,
          inCodeFence: true,
          fenceRole: 'body',
          blockquoteDepth: 0,
          listKind: 'none',
          tokens,
        };
      }
      inTable = false;
      continue;
    }

    const fenceOpen = FENCE_OPEN_RE.exec(line);
    if (fenceOpen) {
      const delim = fenceOpen[1];
      const info = fenceOpen[2];
      // Prevent backtick info string from containing backticks (CommonMark rule)
      if (!(delim[0] === '`' && info.includes('`'))) {
        activeFence = { char: delim[0], length: delim.length };
        blockClasses.push('lj-src-codeblock', 'lj-src-codeblock-start');
        const delimStart = line.indexOf(delim);
        pushToken(tokens, delimStart, delimStart + delim.length, 'lj-src-syntax lj-src-fence-mark');
        const infoStart = delimStart + delim.length;
        if (info.trim().length > 0) {
          pushToken(tokens, infoStart, line.length, 'lj-src-fence-lang');
        }
        results[i] = {
          lineIndex: i,
          blockClass: blockClasses.join(' '),
          headingLevel: 0,
          inCodeFence: true,
          fenceRole: 'start',
          blockquoteDepth: 0,
          listKind: 'none',
          tokens,
        };
        inTable = false;
        continue;
      }
    }

    // Table separator line
    if (isTableSeparatorLine(line)) {
      blockClasses.push('lj-src-table-sep');
      for (let c = 0; c < line.length; c++) {
        if (line[c] === '|') pushToken(tokens, c, c + 1, 'lj-src-syntax lj-src-table-pipe');
        else if (line[c] === '-' || line[c] === ':') pushToken(tokens, c, c + 1, 'lj-src-syntax');
      }
      // Upgrade previous pipe-containing line to table header
      if (i > 0 && !results[i - 1].inCodeFence && lines[i - 1].includes('|')) {
        const prev = results[i - 1];
        if (!prev.blockClass.includes('lj-src-table-header')) {
          prev.blockClass = [prev.blockClass, 'lj-src-table-header'].filter(Boolean).join(' ');
          tokenizeTablePipes(lines[i - 1], prev.tokens);
        }
      }
      inTable = true;
      results[i] = {
        lineIndex: i,
        blockClass: blockClasses.join(' '),
        headingLevel: 0,
        inCodeFence: false,
        fenceRole: 'none',
        blockquoteDepth: 0,
        listKind: 'none',
        tokens,
      };
      continue;
    }

    if (inTable && line.includes('|') && line.trim().length > 0) {
      blockClasses.push('lj-src-table-row');
      tokenizeTableRow(line, tokens);
      results[i] = {
        lineIndex: i,
        blockClass: blockClasses.join(' '),
        headingLevel: 0,
        inCodeFence: false,
        fenceRole: 'none',
        blockquoteDepth: 0,
        listKind: 'none',
        tokens,
      };
      continue;
    }
    inTable = false;

    // Horizontal rule
    if (HR_RE.test(line)) {
      blockClasses.push('lj-src-hr');
      pushToken(tokens, 0, line.length, 'lj-src-hr-mark');
      results[i] = {
        lineIndex: i,
        blockClass: blockClasses.join(' '),
        headingLevel: 0,
        inCodeFence: false,
        fenceRole: 'none',
        blockquoteDepth: 0,
        listKind: 'none',
        tokens,
      };
      continue;
    }

    let cursor = 0;
    let blockquoteDepth = 0;
    let headingLevel: 0 | 1 | 2 | 3 | 4 | 5 | 6 = 0;
    let listKind: SourceLineAnalysis['listKind'] = 'none';
    let extraInlineClass = '';

    // Blockquote prefix
    const bqMatch = BLOCKQUOTE_RE.exec(line);
    if (bqMatch) {
      const prefix = bqMatch[1];
      blockquoteDepth = (prefix.match(/>/g) || []).length;
      blockClasses.push('lj-src-blockquote');
      for (let c = 0; c < prefix.length; c++) {
        if (prefix[c] === '>') {
          pushToken(tokens, c, c + 1, 'lj-src-syntax lj-src-quote-mark');
        }
      }
      cursor = prefix.length;
    }

    const rest = line.slice(cursor);

    // ATX Heading (also allowed inside blockquote)
    const headingMatch = ATX_HEADING_RE.exec(rest);
    if (headingMatch) {
      headingLevel = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blockClasses.push(`lj-src-h${headingLevel}`);
      pushToken(tokens, cursor, cursor + headingMatch[0].length, 'lj-src-syntax lj-src-heading-mark');
      cursor += headingMatch[0].length;
    } else {
      // Task list item
      const taskMatch = TASK_RE.exec(rest);
      if (taskMatch) {
        const indentLen = taskMatch[1].length;
        const markStart = cursor + indentLen;
        const markEnd = markStart + taskMatch[2].length;
        const checked = taskMatch[3].toLowerCase() === 'x';
        listKind = checked ? 'task-checked' : 'task-unchecked';
        blockClasses.push('lj-src-list-item', checked ? 'lj-src-task-done' : 'lj-src-task-open');
        pushToken(
          tokens,
          markStart,
          markEnd,
          checked ? 'lj-src-task-checked-mark' : 'lj-src-task-unchecked'
        );
        cursor = markEnd + taskMatch[4].length;
        if (checked) {
          extraInlineClass = 'lj-src-task-checked-text';
        }
      } else {
        const bulletMatch = BULLET_RE.exec(rest);
        if (bulletMatch) {
          const markStart = cursor + bulletMatch[1].length;
          const markEnd = markStart + bulletMatch[2].length;
          listKind = 'bullet';
          blockClasses.push('lj-src-list-item');
          pushToken(tokens, markStart, markEnd, 'lj-src-list-mark');
          cursor = markEnd + bulletMatch[3].length;
        } else {
          const orderedMatch = ORDERED_RE.exec(rest);
          if (orderedMatch) {
            const markStart = cursor + orderedMatch[1].length;
            const markEnd = markStart + orderedMatch[2].length;
            listKind = 'ordered';
            blockClasses.push('lj-src-list-item');
            pushToken(tokens, markStart, markEnd, 'lj-src-list-mark');
            cursor = markEnd + orderedMatch[3].length;
          }
        }
      }
    }

    const inlineTokens = tokenizeInlineMarkdown(line, cursor, line.length, extraInlineClass);
    if (extraInlineClass && cursor < line.length) {
      // Fill uncovered checked-task text spans with strikethrough muted class
      let pos = cursor;
      for (const tok of inlineTokens) {
        if (tok.from > pos) {
          pushToken(tokens, pos, tok.from, extraInlineClass);
        }
        tokens.push(tok);
        pos = Math.max(pos, tok.to);
      }
      if (pos < line.length) {
        pushToken(tokens, pos, line.length, extraInlineClass);
      }
    } else {
      tokens.push(...inlineTokens);
    }

    results[i] = {
      lineIndex: i,
      blockClass: blockClasses.join(' '),
      headingLevel,
      inCodeFence: false,
      fenceRole: 'none',
      blockquoteDepth,
      listKind,
      tokens,
    };
  }

  return results;
}

function tokenizeTablePipes(line: string, existing: InlineToken[]): void {
  const existingPipeStarts = new Set(
    existing.filter((t) => t.className.includes('lj-src-table-pipe')).map((t) => t.from)
  );
  for (let c = 0; c < line.length; c++) {
    if (line[c] === '|' && !existingPipeStarts.has(c)) {
      existing.push({ from: c, to: c + 1, className: 'lj-src-syntax lj-src-table-pipe' });
    }
  }
  existing.sort((a, b) => a.from - b.from || a.to - b.to);
}

function tokenizeTableRow(line: string, tokens: InlineToken[]): void {
  let segStart = 0;
  for (let c = 0; c <= line.length; c++) {
    if (c === line.length || (line[c] === '|' && line[c - 1] !== '\\')) {
      if (c > segStart) {
        tokens.push(...tokenizeInlineMarkdown(line, segStart, c));
      }
      if (c < line.length && line[c] === '|') {
        pushToken(tokens, c, c + 1, 'lj-src-syntax lj-src-table-pipe');
      }
      segStart = c + 1;
    }
  }
}

/**
 * Convert raw string offset (where lines are joined by '\n') into a ProseMirror position
 * inside a `doc -> line+` document where each line node has size `text.length + 2`.
 */
export function rawOffsetToPmPos(lines: string[], rawOffset: number): number {
  const safeLines = lines.length > 0 ? lines : [''];
  let remaining = Math.max(0, rawOffset);
  let pmPos = 1; // enter first line node
  for (let i = 0; i < safeLines.length; i++) {
    const len = safeLines[i].length;
    if (remaining <= len) {
      return pmPos + remaining;
    }
    remaining -= len + 1; // skip '\n'
    if (i === safeLines.length - 1) {
      return pmPos + len;
    }
    pmPos += len + 2; // close current line node + open next line node
  }
  return pmPos;
}

/**
 * Convert a ProseMirror position inside a `doc -> line+` document back to a raw string offset.
 */
export function pmPosToRawOffset(lines: string[], pmPos: number): number {
  const safeLines = lines.length > 0 ? lines : [''];
  if (pmPos <= 1) return 0;
  let lineStartPm = 1;
  let rawStart = 0;
  for (let i = 0; i < safeLines.length; i++) {
    const len = safeLines[i].length;
    const lineEndPm = lineStartPm + len;
    if (pmPos <= lineEndPm) {
      return rawStart + Math.max(0, pmPos - lineStartPm);
    }
    if (i === safeLines.length - 1) {
      return rawStart + len;
    }
    // Position sitting at node boundary between line i and line i+1
    if (pmPos === lineEndPm + 1) {
      return rawStart + len;
    }
    lineStartPm += len + 2;
    rawStart += len + 1;
  }
  return rawStart;
}

/**
 * Return the raw line start/end offsets and line indices touched by selection `[start, end]`.
 */
function getTouchedLineRange(content: string, start: number, end: number): {
  rangeStart: number;
  rangeEnd: number;
  lines: string[];
} {
  const safeStart = Math.max(0, Math.min(content.length, Math.min(start, end)));
  const safeEnd = Math.max(safeStart, Math.min(content.length, Math.max(start, end)));
  const rangeStart = content.lastIndexOf('\n', Math.max(0, safeStart - 1)) + 1;
  // If selection ends exactly at start of a new line and is non-empty, exclude that trailing line
  const effectiveEnd =
    safeEnd > safeStart && content[safeEnd - 1] === '\n' ? safeEnd - 1 : safeEnd;
  const nlIdx = content.indexOf('\n', effectiveEnd);
  const rangeEnd = nlIdx === -1 ? content.length : nlIdx;
  return {
    rangeStart,
    rangeEnd,
    lines: content.slice(rangeStart, rangeEnd).split('\n'),
  };
}

/**
 * Smart toggle inline wrapper: unwraps if already wrapped around selection or inside selection,
 * otherwise wraps selection (or placeholder) and selects the inner text.
 */
export function toggleInlineWrap(
  content: string,
  start: number,
  end: number,
  prefix: string,
  suffix: string,
  placeholder = '文本'
): TextEditResult {
  const s = Math.max(0, Math.min(content.length, Math.min(start, end)));
  const e = Math.max(s, Math.min(content.length, Math.max(start, end)));
  const selected = content.slice(s, e);

  // Case 1: surrounding text already has exact prefix/suffix
  if (
    s >= prefix.length &&
    e + suffix.length <= content.length &&
    content.slice(s - prefix.length, s) === prefix &&
    content.slice(e, e + suffix.length) === suffix
  ) {
    const next =
      content.slice(0, s - prefix.length) +
      selected +
      content.slice(e + suffix.length);
    return {
      content: next,
      start: s - prefix.length,
      end: e - prefix.length,
    };
  }

  // Case 2: selection itself includes prefix and suffix
  if (
    selected.length >= prefix.length + suffix.length &&
    selected.startsWith(prefix) &&
    selected.endsWith(suffix)
  ) {
    const inner = selected.slice(prefix.length, selected.length - suffix.length);
    const next = content.slice(0, s) + inner + content.slice(e);
    return {
      content: next,
      start: s,
      end: s + inner.length,
    };
  }

  // Case 3: wrap selection or placeholder
  const inner = selected || placeholder;
  const next = content.slice(0, s) + prefix + inner + suffix + content.slice(e);
  return {
    content: next,
    start: s + prefix.length,
    end: s + prefix.length + inner.length,
  };
}

/**
 * Set or toggle ATX heading level on all lines overlapped by `[start, end]`.
 */
export function setLineHeading(
  content: string,
  start: number,
  end: number,
  level: 0 | 1 | 2 | 3 | 4 | 5 | 6,
  toggleIfSame = false
): TextEditResult {
  const { rangeStart, rangeEnd, lines } = getTouchedLineRange(content, start, end);
  const targetPrefix = level > 0 ? `${'#'.repeat(level)} ` : '';
  const allMatch =
    level > 0 &&
    lines.every((ln) => new RegExp(`^#{${level}}(?:\\s+|$)`).test(ln));

  const nextPrefix = toggleIfSame && allMatch ? '' : targetPrefix;
  const updatedLines = lines.map((ln) => `${nextPrefix}${ln.replace(/^#{1,6}\s+/, '')}`);
  const updatedBlock = updatedLines.join('\n');
  const nextContent = content.slice(0, rangeStart) + updatedBlock + content.slice(rangeEnd);

  if (start === end && lines.length === 1) {
    const delta = updatedBlock.length - lines[0].length;
    const nextPos = Math.max(rangeStart, Math.min(rangeStart + updatedBlock.length, start + delta));
    return { content: nextContent, start: nextPos, end: nextPos };
  }

  return {
    content: nextContent,
    start: rangeStart,
    end: rangeStart + updatedBlock.length,
  };
}

const LIST_PREFIX_RE = /^(\s*)(?:[-*+]\s+\[(?: |x|X)\]\s+|[-*+]\s+|\d+\.\s+)/;
const QUOTE_PREFIX_RE = /^(\s*)>\s?/;

/**
 * Toggle bullet list, ordered list, task list, or blockquote prefix across selected lines.
 */
export function toggleLinePrefix(
  content: string,
  start: number,
  end: number,
  kind: 'bullet' | 'ordered' | 'task' | 'quote'
): TextEditResult {
  const { rangeStart, rangeEnd, lines } = getTouchedLineRange(content, start, end);
  const nonEmpty = lines.filter((ln) => ln.trim().length > 0);
  const targetLines = nonEmpty.length > 0 ? nonEmpty : lines;

  const isAlreadyKind = (ln: string): boolean => {
    switch (kind) {
      case 'bullet':
        return /^\s*[-*+]\s+(?!\[(?: |x|X)\]\s)/.test(ln);
      case 'ordered':
        return /^\s*\d+\.\s+/.test(ln);
      case 'task':
        return /^\s*[-*+]\s+\[(?: |x|X)\]\s+/.test(ln);
      case 'quote':
        return QUOTE_PREFIX_RE.test(ln);
    }
  };

  const shouldRemove = targetLines.every(isAlreadyKind);
  let orderedCounter = 1;

  const updatedLines = lines.map((ln) => {
    if (nonEmpty.length > 0 && ln.trim().length === 0) return ln;
    if (shouldRemove) {
      if (kind === 'quote') {
        return ln.replace(QUOTE_PREFIX_RE, '$1');
      }
      return ln.replace(LIST_PREFIX_RE, '$1');
    }
    if (kind === 'quote') {
      return QUOTE_PREFIX_RE.test(ln) ? ln : `> ${ln}`;
    }
    const indent = (/^(\s*)/.exec(ln)?.[1] ?? '');
    const stripped = ln.replace(LIST_PREFIX_RE, '').replace(/^\s*/, '');
    if (kind === 'bullet') return `${indent}- ${stripped}`;
    if (kind === 'task') return `${indent}- [ ] ${stripped}`;
    const num = orderedCounter++;
    return `${indent}${num}. ${stripped}`;
  });

  const updatedBlock = updatedLines.join('\n');
  const nextContent = content.slice(0, rangeStart) + updatedBlock + content.slice(rangeEnd);

  if (start === end && lines.length === 1) {
    const delta = updatedBlock.length - lines[0].length;
    const nextPos = Math.max(rangeStart, Math.min(rangeStart + updatedBlock.length, start + delta));
    return { content: nextContent, start: nextPos, end: nextPos };
  }

  return {
    content: nextContent,
    start: rangeStart,
    end: rangeStart + updatedBlock.length,
  };
}

/**
 * Insert a block Markdown snippet (e.g. table or horizontal rule) cleanly on its own line.
 */
export function insertBlockText(
  content: string,
  start: number,
  end: number,
  blockText: string
): TextEditResult {
  const s = Math.max(0, Math.min(content.length, Math.min(start, end)));
  const e = Math.max(s, Math.min(content.length, Math.max(start, end)));
  const prefixNewline = s > 0 && content[s - 1] !== '\n' ? '\n' : '';
  const suffixNewline = e < content.length && content[e] !== '\n' ? '\n' : '';
  const insertion = `${prefixNewline}${blockText}${suffixNewline || '\n'}`;
  const nextContent = content.slice(0, s) + insertion + content.slice(e);
  const nextPos = s + insertion.length;
  return { content: nextContent, start: nextPos, end: nextPos };
}

/**
 * Compute single- or multi-line 2-space Tab / Shift+Tab indentation.
 */
export function computeTabIndent(
  content: string,
  start: number,
  end: number,
  outdent: boolean
): TextEditResult {
  const s = Math.max(0, Math.min(content.length, Math.min(start, end)));
  const e = Math.max(s, Math.min(content.length, Math.max(start, end)));

  // Collapsed cursor without Shift: simple 2-space insertion
  if (s === e && !outdent) {
    return {
      content: content.slice(0, s) + '  ' + content.slice(e),
      start: s + 2,
      end: s + 2,
    };
  }

  const { rangeStart, rangeEnd, lines } = getTouchedLineRange(content, s, e);
  let firstDelta = 0;
  let totalDelta = 0;

  const updatedLines = lines.map((ln, idx) => {
    if (outdent) {
      let nextLn = ln;
      let removed = 0;
      if (ln.startsWith('  ')) {
        nextLn = ln.slice(2);
        removed = 2;
      } else if (ln.startsWith('\t') || ln.startsWith(' ')) {
        nextLn = ln.slice(1);
        removed = 1;
      }
      if (idx === 0) firstDelta = -removed;
      totalDelta -= removed;
      return nextLn;
    }
    if (idx === 0) firstDelta = 2;
    totalDelta += 2;
    return `  ${ln}`;
  });

  const updatedBlock = updatedLines.join('\n');
  const nextContent = content.slice(0, rangeStart) + updatedBlock + content.slice(rangeEnd);
  const nextStart = Math.max(rangeStart, s + firstDelta);
  const nextEnd = Math.max(nextStart, e + totalDelta);
  return { content: nextContent, start: nextStart, end: nextEnd };
}

/**
 * Compute auto-continuation on Enter for lists, task lists, blockquotes, and indented code lines.
 * Returns null if standard newline splitting should be used.
 */
export function computeEnterContinuation(
  content: string,
  pos: number,
  inCodeFence = false
): TextEditResult | null {
  const safePos = Math.max(0, Math.min(content.length, pos));
  const lineStart = content.lastIndexOf('\n', Math.max(0, safePos - 1)) + 1;
  const lineBeforeCursor = content.slice(lineStart, safePos);

  if (inCodeFence) {
    const indent = /^([ \t]+)/.exec(lineBeforeCursor)?.[1] ?? '';
    if (!indent) return null;
    const insertion = `\n${indent}`;
    return {
      content: content.slice(0, safePos) + insertion + content.slice(safePos),
      start: safePos + insertion.length,
      end: safePos + insertion.length,
    };
  }

  const taskMatch = /^(\s*)- \[(?: |x|X)\]\s(.*)$/.exec(lineBeforeCursor);
  if (taskMatch) {
    if (!taskMatch[2].trim()) {
      return {
        content: content.slice(0, lineStart) + content.slice(safePos),
        start: lineStart,
        end: lineStart,
      };
    }
    const insertion = `\n${taskMatch[1]}- [ ] `;
    return {
      content: content.slice(0, safePos) + insertion + content.slice(safePos),
      start: safePos + insertion.length,
      end: safePos + insertion.length,
    };
  }

  const ulMatch = /^(\s*)([-*+])\s(.*)$/.exec(lineBeforeCursor);
  if (ulMatch) {
    if (!ulMatch[3].trim()) {
      return {
        content: content.slice(0, lineStart) + content.slice(safePos),
        start: lineStart,
        end: lineStart,
      };
    }
    const insertion = `\n${ulMatch[1]}${ulMatch[2]} `;
    return {
      content: content.slice(0, safePos) + insertion + content.slice(safePos),
      start: safePos + insertion.length,
      end: safePos + insertion.length,
    };
  }

  const olMatch = /^(\s*)(\d+)\.\s(.*)$/.exec(lineBeforeCursor);
  if (olMatch) {
    if (!olMatch[3].trim()) {
      return {
        content: content.slice(0, lineStart) + content.slice(safePos),
        start: lineStart,
        end: lineStart,
      };
    }
    const insertion = `\n${olMatch[1]}${Number(olMatch[2]) + 1}. `;
    return {
      content: content.slice(0, safePos) + insertion + content.slice(safePos),
      start: safePos + insertion.length,
      end: safePos + insertion.length,
    };
  }

  const quoteMatch = /^(\s*>\s?)(.*)$/.exec(lineBeforeCursor);
  if (quoteMatch) {
    if (!quoteMatch[2].trim()) {
      return {
        content: content.slice(0, lineStart) + content.slice(safePos),
        start: lineStart,
        end: lineStart,
      };
    }
    const insertion = `\n${quoteMatch[1]}`;
    return {
      content: content.slice(0, safePos) + insertion + content.slice(safePos),
      start: safePos + insertion.length,
      end: safePos + insertion.length,
    };
  }

  return null;
}

/**
 * Inspect active formatting state at cursor/selection `[start, end]` for toolbar sync.
 */
export function detectSourceFormatState(
  content: string,
  start: number,
  end: number
): SourceFormatState {
  const safeStart = Math.max(0, Math.min(content.length, Math.min(start, end)));
  const safeEnd = Math.max(safeStart, Math.min(content.length, Math.max(start, end)));
  const lines = content.split('\n');
  const analysis = analyzeMarkdownSource(lines);

  const before = content.slice(0, safeStart).split('\n');
  const lineIndex = Math.min(lines.length - 1, Math.max(0, before.length - 1));
  const colIndex = before[before.length - 1]?.length ?? 0;
  const lineInfo = analysis[lineIndex];

  const heading =
    lineInfo && lineInfo.headingLevel > 0
      ? (`h${lineInfo.headingLevel}` as SourceFormatState['heading'])
      : 'p';

  let bold = false;
  let italic = false;
  let strike = false;
  let highlight = false;
  let code = false;

  if (lineInfo && !lineInfo.inCodeFence) {
    const selLen = safeEnd - safeStart;
    const isCollapsed = selLen === 0;
    const lineStartRaw = safeStart - colIndex;
    const selEndInLine = Math.min(lines[lineIndex].length, safeEnd - lineStartRaw);

    for (const tok of lineInfo.tokens) {
      const covers = isCollapsed
        ? colIndex >= tok.from && colIndex <= tok.to
        : colIndex >= tok.from && selEndInLine <= tok.to && selEndInLine > colIndex;
      if (!covers) continue;
      if (tok.className.includes('lj-src-bold-italic')) {
        bold = true;
        italic = true;
      } else if (tok.className.includes('lj-src-bold')) {
        bold = true;
      }
      if (tok.className.includes('lj-src-italic')) italic = true;
      if (tok.className.includes('lj-src-strike')) strike = true;
      if (tok.className.includes('lj-src-highlight')) highlight = true;
      if (tok.className.includes('lj-src-inline-code')) code = true;
    }
  }

  return {
    heading,
    bold,
    italic,
    strike,
    highlight,
    code,
    bulletList: lineInfo?.listKind === 'bullet',
    orderedList: lineInfo?.listKind === 'ordered',
    taskList: lineInfo?.listKind === 'task-unchecked' || lineInfo?.listKind === 'task-checked',
    blockquote: Boolean(lineInfo && lineInfo.blockquoteDepth > 0),
    codeBlock: Boolean(lineInfo?.inCodeFence),
    line: lineIndex + 1,
    col: colIndex + 1,
  };
}

/**
 * Find a wikilink, Markdown link, or bare URL under `col` in `lineText`.
 */
export function findLinkAtOffset(lineText: string, col: number): SourceLinkMatch | null {
  if (!lineText) return null;

  // WikiLink [[target|label]] or [[target]]
  const wikiRe = /\[\[([^|\]]+)(?:\|[^\]]+)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wikiRe.exec(lineText)) !== null) {
    if (col >= m.index && col <= m.index + m[0].length) {
      const target = m[1].trim();
      if (target) return { kind: 'wiki', target };
    }
  }

  // Markdown link [label](href)
  const mdLinkRe = /(?<!!)\[([^\]]+)\]\(([^)]+)\)/g;
  while ((m = mdLinkRe.exec(lineText)) !== null) {
    if (col >= m.index && col <= m.index + m[0].length) {
      const href = m[2].trim();
      if (/^(https?:|mailto:)/i.test(href)) {
        return { kind: 'url', target: href };
      }
      if (href && !href.startsWith('#')) {
        return { kind: 'file', target: href };
      }
    }
  }

  // Bare URL
  const bareUrlRe = /https?:\/\/[^\s<>)\]]+/gi;
  while ((m = bareUrlRe.exec(lineText)) !== null) {
    const clean = m[0].replace(/[.,;:!?]+$/, '');
    if (col >= m.index && col <= m.index + clean.length) {
      return { kind: 'url', target: clean };
    }
  }

  return null;
}
