import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Annotation,
  Compartment,
  EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Extension,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { defaultKeymap, history, redo as cmRedo, redoDepth, undo as cmUndo, undoDepth } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { GFM } from '@lezer/markdown';
import { toLocalAssetUrl } from '../utils/markdown.js';
import { isSaveShortcutEvent, matchMarkdownShortcut } from '../utils/shortcuts.js';
import {
  EMPTY_ACTIVE_FORMATS,
  INITIAL_CURSOR_POSITION,
  applyFormatPainterSnapshot,
  continueMarkdownListOnEnter,
  detectActiveMarkdownFormats,
  extractFormatPainterSnapshot,
  findLinkTargetAtOffset,
  getCursorPosition,
  hasBlockFormat,
  indentMarkdownLines,
  insertBlockSnippet,
  isGfmTableSeparatorLine,
  isSafeImageUrl,
  isSafeLinkUrl,
  parseGfmTableBlock,
  renderSafeInlineMarkdownHtml,
  setHeadingLevel,
  toggleCodeBlock,
  toggleInlineFormat,
  toggleLinePrefix,
  type ActiveMarkdownFormats,
  type CaptureFormatResult,
  type CursorPosition,
  type FormatPainterSnapshot,
  type HeadingLevelValue,
  type InlineFormatMarker,
  type LinePrefixKind,
  type MarkdownLinkTarget,
  type ParsedGfmTable,
  type TextEditResult,
} from '../utils/markdownSourceTools.js';
import {
  EMPTY_TABLE_STATE,
  applyGfmTableAction,
  findGfmTableAtOffset,
  generateMarkdownTableSnippet,
  getSourceTableState,
  navigateGfmTableCell,
  type ActiveTableState,
  type TableActionId,
} from '../utils/markdownTableTools.js';

export interface LiveMarkdownHistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

export interface LiveMarkdownSourceEditorHandle {
  focus: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  toggleInline: (marker: InlineFormatMarker, placeholder: string) => void;
  toggleLinePrefix: (kind: LinePrefixKind) => void;
  setHeading: (level: HeadingLevelValue) => void;
  toggleCodeBlock: (placeholder?: string) => void;
  insertBlock: (blockText: string) => void;
  insertText: (text: string) => void;
  jumpToLine: (lineNumber: number) => void;
  jumpToOffset: (offset: number) => void;
  captureFormatPainter: () => CaptureFormatResult;
  applyFormatPainter: (snapshot: FormatPainterSnapshot) => boolean;
  runTableAction: (action: TableActionId) => { ok: boolean; copiedText?: string; message?: string };
  insertTableGrid: (rows: number, cols: number) => void;
  requestMeasure: () => void;
  getSelectionSnapshot: () => {
    from: number;
    to: number;
    selectedText: string;
    hasSelection: boolean;
    cursorLine: number;
    contextBefore: string;
    contextAfter: string;
  } | null;
  applyAgentEdit: (opts: {
    action: 'replace_selection' | 'insert_at_cursor';
    markdown: string;
    position?: 'cursor' | 'end';
    expectedSelection?: string;
  }) => {
    ok: boolean;
    error?: string;
    oldText?: string;
    newText?: string;
    prevContent?: string;
    prevSelectionFrom?: number;
    prevSelectionTo?: number;
    range?: { from: number; to: number };
  };
  clearAgentHighlight: () => void;
  revertAgentEdit: (prevContent: string, prevFrom?: number, prevTo?: number) => void;
}

export interface LiveMarkdownSourceEditorProps {
  docKey: string;
  docFilePath: string | null;
  value: string;
  canEdit?: boolean;
  showLineNumbers: boolean;
  isFullscreen?: boolean;
  editorZoom?: number;
  previewCollapsed?: boolean;
  isMacPlatform: boolean;
  placeholder?: string;
  formatPainterActive?: boolean;
  onFormatPainterMouseUp?: () => void;
  onChange: (nextValue: string) => void;
  onStatusChange?: (status: {
    formats: ActiveMarkdownFormats;
    cursor: CursorPosition;
    history: LiveMarkdownHistoryState;
    tableState: ActiveTableState;
  }) => void;
  onTableContextMenu?: (pos: { x: number; y: number }) => void;
  onNavigateLink?: (target: MarkdownLinkTarget) => void;
  onUploadImage?: (file: File) => void;
  onTriggerImagePicker?: () => void;
  onRequestSave?: () => void;
}

interface EditorCallbacks {
  onChange: (nextValue: string) => void;
  onStatusChange?: LiveMarkdownSourceEditorProps['onStatusChange'];
  onNavigateLink?: (target: MarkdownLinkTarget) => void;
  onUploadImage?: (file: File) => void;
  onTriggerImagePicker?: () => void;
  onRequestSave?: () => void;
  onFormatPainterMouseUp?: () => void;
  onTableContextMenu?: (pos: { x: number; y: number }) => void;
}

const refreshDecorationsEffect = StateEffect.define<null>();
const externalSyncAnnotation = Annotation.define<boolean>();
const setAgentHighlightEffect = StateEffect.define<{ from: number; to: number } | null>();

const agentHighlightField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decos, tr) {
    let next = decos.map(tr.changes);
    for (const eff of tr.effects) {
      if (eff.is(setAgentHighlightEffect)) {
        if (!eff.value || eff.value.to <= eff.value.from) {
          next = Decoration.none;
        } else {
          const from = Math.max(0, Math.min(tr.state.doc.length, eff.value.from));
          const to = Math.max(from, Math.min(tr.state.doc.length, eff.value.to));
          next =
            to > from
              ? Decoration.set([Decoration.mark({ class: 'cm-agent-diff-highlight' }).range(from, to)])
              : Decoration.none;
        }
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function getFenceInfoByLine(
  docText: string
): Array<{ inCode: boolean; role: 'none' | 'open' | 'body' | 'close'; lang: string }> {
  const lines = docText.split('\n');
  const result: Array<{ inCode: boolean; role: 'none' | 'open' | 'body' | 'close'; lang: string }> = new Array(
    lines.length
  );
  let openChar: '`' | '~' | null = null;
  let openLen = 0;
  let openLang = '';

  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (openChar === null) {
      if (m) {
        openChar = m[1][0] as '`' | '~';
        openLen = m[1].length;
        openLang = m[2].trim().split(/\s+/)[0] || '';
        result[i] = { inCode: true, role: 'open', lang: openLang };
      } else {
        result[i] = { inCode: false, role: 'none', lang: '' };
      }
    } else if (m && m[1][0] === openChar && m[1].length >= openLen && m[2].trim() === '') {
      result[i] = { inCode: true, role: 'close', lang: openLang };
      openChar = null;
      openLen = 0;
      openLang = '';
    } else {
      result[i] = { inCode: true, role: 'body', lang: openLang };
    }
  }
  return result;
}

interface TableBlockSpan {
  from: number;
  to: number;
  startLine: number;
  endLine: number;
  parsed: ParsedGfmTable;
  lineOffsets: number[];
}

function findTableBlocks(state: EditorState, fenceInfo: Array<{ inCode: boolean }>): TableBlockSpan[] {
  const doc = state.doc;
  const total = doc.lines;
  const blocks: TableBlockSpan[] = [];

  let lineNo = 1;
  while (lineNo <= total) {
    if (fenceInfo[lineNo - 1]?.inCode) {
      lineNo++;
      continue;
    }
    const lineObj = doc.line(lineNo);
    const trimmed = lineObj.text.trim();
    if (!trimmed || !trimmed.includes('|')) {
      lineNo++;
      continue;
    }
    if (lineNo + 1 > total || fenceInfo[lineNo]?.inCode) {
      lineNo++;
      continue;
    }
    const nextLineObj = doc.line(lineNo + 1);
    if (!isGfmTableSeparatorLine(nextLineObj.text)) {
      lineNo++;
      continue;
    }

    const linesText: string[] = [lineObj.text, nextLineObj.text];
    const lineOffsets: number[] = [lineObj.from, nextLineObj.from];
    let endLineNo = lineNo + 1;
    while (endLineNo + 1 <= total) {
      if (fenceInfo[endLineNo]?.inCode) break;
      const cand = doc.line(endLineNo + 1);
      if (!cand.text.trim() || !cand.text.includes('|')) break;
      linesText.push(cand.text);
      lineOffsets.push(cand.from);
      endLineNo++;
    }

    const parsed = parseGfmTableBlock(linesText);
    if (parsed) {
      blocks.push({
        from: doc.line(lineNo).from,
        to: doc.line(endLineNo).to,
        startLine: lineNo,
        endLine: endLineNo,
        parsed,
        lineOffsets,
      });
      lineNo = endLineNo + 1;
    } else {
      lineNo++;
    }
  }
  return blocks;
}

class CodeLangBadgeWidget extends WidgetType {
  readonly lang: string;
  constructor(lang: string) {
    super();
    this.lang = lang;
  }
  eq(other: CodeLangBadgeWidget): boolean {
    return this.lang === other.lang;
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-md-codeblock-lang';
    el.textContent = this.lang || 'CODE';
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

class TaskCheckboxWidget extends WidgetType {
  readonly checked: boolean;
  readonly bracketStart: number;
  readonly bracketEnd: number;
  readonly canEdit: boolean;

  constructor(checked: boolean, bracketStart: number, bracketEnd: number, canEdit: boolean) {
    super();
    this.checked = checked;
    this.bracketStart = bracketStart;
    this.bracketEnd = bracketEnd;
    this.canEdit = canEdit;
  }

  eq(other: TaskCheckboxWidget): boolean {
    return (
      this.checked === other.checked &&
      this.bracketStart === other.bracketStart &&
      this.bracketEnd === other.bracketEnd &&
      this.canEdit === other.canEdit
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'cm-md-task-wrap';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'cm-md-task-checkbox';
    cb.checked = this.checked;
    cb.disabled = !this.canEdit;
    cb.setAttribute('aria-label', this.checked ? '标记为未完成' : '标记为已完成');
    cb.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    cb.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.canEdit) return;
      const replacement = this.checked ? '[ ]' : '[x]';
      view.dispatch({
        changes: { from: this.bracketStart, to: this.bracketEnd, insert: replacement },
        userEvent: 'input',
      });
    });
    wrap.appendChild(cb);
    return wrap;
  }

  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click' || event.type === 'change';
  }
}

class ImagePreviewWidget extends WidgetType {
  readonly alt: string;
  readonly url: string;
  readonly from: number;
  readonly to: number;
  readonly inlinePreview: boolean;

  constructor(alt: string, url: string, from: number, to: number, inlinePreview: boolean) {
    super();
    this.alt = alt;
    this.url = url;
    this.from = from;
    this.to = to;
    this.inlinePreview = inlinePreview;
  }

  eq(other: ImagePreviewWidget): boolean {
    return (
      this.alt === other.alt &&
      this.url === other.url &&
      this.from === other.from &&
      this.to === other.to &&
      this.inlinePreview === other.inlinePreview
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const figure = document.createElement('div');
    figure.className = this.inlinePreview ? 'cm-md-image-card cm-md-image-card-live' : 'cm-md-image-card';

    const img = document.createElement('img');
    img.src = this.url;
    img.alt = this.alt || '文档图片';
    img.loading = 'lazy';
    img.className = 'cm-md-image-el';

    const fallback = document.createElement('div');
    fallback.className = 'cm-md-image-fallback';
    fallback.hidden = true;
    fallback.textContent = `图片加载失败：${this.alt || this.url}`;

    img.addEventListener('error', () => {
      img.hidden = true;
      fallback.hidden = false;
    });

    if (this.alt) {
      const caption = document.createElement('div');
      caption.className = 'cm-md-image-caption';
      caption.textContent = this.alt;
      figure.appendChild(img);
      figure.appendChild(fallback);
      figure.appendChild(caption);
    } else {
      figure.appendChild(img);
      figure.appendChild(fallback);
    }

    if (!this.inlinePreview) {
      figure.title = '点击编辑图片 Markdown 源码';
      figure.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        view.dispatch({ selection: { anchor: this.from } });
        view.focus();
      });
    }

    return figure;
  }

  ignoreEvent(event: Event): boolean {
    return !this.inlinePreview && event.type === 'mousedown';
  }
}

class GfmTableWidget extends WidgetType {
  readonly parsed: ParsedGfmTable;
  readonly startOffset: number;
  readonly lineOffsets: number[];
  readonly getCallbacks: () => EditorCallbacks;

  constructor(
    parsed: ParsedGfmTable,
    startOffset: number,
    lineOffsets: number[],
    getCallbacks: () => EditorCallbacks
  ) {
    super();
    this.parsed = parsed;
    this.startOffset = startOffset;
    this.lineOffsets = lineOffsets;
    this.getCallbacks = getCallbacks;
  }

  eq(other: GfmTableWidget): boolean {
    return (
      this.startOffset === other.startOffset &&
      this.parsed.headers.length === other.parsed.headers.length &&
      this.parsed.rows.length === other.parsed.rows.length &&
      this.parsed.headers.every((h, i) => h === other.parsed.headers[i]) &&
      this.parsed.alignments.every((a, i) => a === other.parsed.alignments[i]) &&
      this.parsed.rows.every((r, ri) => r.every((c, ci) => c === other.parsed.rows[ri][ci]))
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-table-wrap';
    wrap.title = '点击任意单元格编辑表格源码 · ⌘/Ctrl+点击 链接跳转';

    const table = document.createElement('table');
    table.className = 'cm-md-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    this.parsed.headers.forEach((cell, colIdx) => {
      const th = document.createElement('th');
      th.style.textAlign = this.parsed.alignments[colIdx] || 'left';
      th.innerHTML = renderSafeInlineMarkdownHtml(cell);
      th.dataset.srcLineIdx = '0';
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    this.parsed.rows.forEach((row, rowIdx) => {
      const tr = document.createElement('tr');
      row.forEach((cell, colIdx) => {
        const td = document.createElement('td');
        td.style.textAlign = this.parsed.alignments[colIdx] || 'left';
        td.innerHTML = renderSafeInlineMarkdownHtml(cell);
        td.dataset.srcLineIdx = String(rowIdx + 2);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);

    wrap.addEventListener('mousedown', (e) => {
      const target = e.target as HTMLElement | null;
      const linkEl = target?.closest('a') as HTMLAnchorElement | null;
      if (linkEl) {
        const wikiTarget = linkEl.getAttribute('data-wiki-target');
        const localFile = linkEl.getAttribute('data-local-file');
        const href = linkEl.getAttribute('href') || '';
        if (e.metaKey || e.ctrlKey || view.state.readOnly) {
          e.preventDefault();
          e.stopPropagation();
          if (wikiTarget) {
            this.getCallbacks().onNavigateLink?.({
              kind: 'wiki',
              target: wikiTarget,
              label: linkEl.textContent || wikiTarget,
              from: this.startOffset,
              to: this.startOffset,
            });
            return;
          }
          if (localFile) {
            this.getCallbacks().onNavigateLink?.({
              kind: 'file',
              target: localFile,
              label: linkEl.textContent || localFile,
              from: this.startOffset,
              to: this.startOffset,
            });
            return;
          }
          if (href.startsWith('#crystal-wiki-')) {
            const wt = href.slice('#crystal-wiki-'.length);
            this.getCallbacks().onNavigateLink?.({
              kind: 'wiki',
              target: wt,
              label: linkEl.textContent || wt,
              from: this.startOffset,
              to: this.startOffset,
            });
            return;
          }
          if (href.startsWith('#')) {
            this.getCallbacks().onNavigateLink?.({
              kind: 'anchor',
              target: href.slice(1),
              label: linkEl.textContent || href,
              from: this.startOffset,
              to: this.startOffset,
            });
            return;
          }
          if (isSafeLinkUrl(href) && /^(https?:|mailto:)/i.test(href)) {
            this.getCallbacks().onNavigateLink?.({
              kind: 'external',
              target: href,
              label: linkEl.textContent || href,
              from: this.startOffset,
              to: this.startOffset,
            });
            return;
          }
        }
      }

      e.preventDefault();
      e.stopPropagation();
      const cellEl = target?.closest('th, td') as HTMLElement | null;
      const srcLineIdx = cellEl ? Number(cellEl.dataset.srcLineIdx || '0') : 0;
      const anchor = this.lineOffsets[srcLineIdx] ?? this.startOffset;
      view.dispatch({ selection: { anchor: Math.min(view.state.doc.length, anchor) } });
      view.focus();
    });

    wrap.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('a')) {
        e.preventDefault();
        e.stopPropagation();
      }
    });

    return wrap;
  }

  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click';
  }
}

function buildBlockDecorations(
  state: EditorState,
  getCallbacks: () => EditorCallbacks,
  getDocFilePath: () => string | null
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const docText = state.doc.toString();
  const fenceInfo = getFenceInfoByLine(docText);

  const pending: Array<{ from: number; to: number; deco: Decoration }> = [];
  const tableBlocks = findTableBlocks(state, fenceInfo);
  const tableLineSet = new Set<number>();

  // Always keep table Markdown source visible and render live GFM table preview directly below
  for (const tb of tableBlocks) {
    for (let ln = tb.startLine; ln <= tb.endLine; ln++) tableLineSet.add(ln);
    pending.push({
      from: tb.to,
      to: tb.to,
      deco: Decoration.widget({
        widget: new GfmTableWidget(tb.parsed, tb.from, tb.lineOffsets, getCallbacks),
        side: 1,
        block: true,
      }),
    });
  }

  // Always keep image Markdown source visible and render live preview card directly below
  const soloImageRe = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/;
  const docFilePath = getDocFilePath();
  for (let lineNo = 1; lineNo <= state.doc.lines; lineNo++) {
    if (fenceInfo[lineNo - 1]?.inCode || tableLineSet.has(lineNo)) continue;
    const lineObj = state.doc.line(lineNo);
    const m = soloImageRe.exec(lineObj.text);
    if (!m) continue;
    const alt = m[1];
    const rawUrl = m[2];
    if (!isSafeImageUrl(rawUrl)) continue;
    const resolvedUrl = toLocalAssetUrl(rawUrl, docFilePath);

    pending.push({
      from: lineObj.to,
      to: lineObj.to,
      deco: Decoration.widget({
        widget: new ImagePreviewWidget(alt, resolvedUrl, lineObj.from, lineObj.to, true),
        side: 1,
        block: true,
      }),
    });
  }

  pending.sort((a, b) => a.from - b.from || a.to - b.to);
  for (const item of pending) {
    builder.add(item.from, item.to, item.deco);
  }
  return builder.finish();
}

function createBlockField(
  getCallbacks: () => EditorCallbacks,
  getDocFilePath: () => string | null
): StateField<DecorationSet> {
  return StateField.define<DecorationSet>({
    create(state) {
      return buildBlockDecorations(state, getCallbacks, getDocFilePath);
    },
    update(deco, tr) {
      if (tr.docChanged || tr.effects.some((e) => e.is(refreshDecorationsEffect))) {
        return buildBlockDecorations(tr.state, getCallbacks, getDocFilePath);
      }
      return deco;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}

interface DecoEntry {
  from: number;
  to: number;
  kind: 'line' | 'mark' | 'replace' | 'widget';
  deco: Decoration;
}

function addInlineMarkdownDecorationsForLine(lineText: string, lineFrom: number, out: DecoEntry[]) {
  const occupied: Array<[number, number]> = [];
  const isOccupied = (s: number, e: number) => occupied.some(([os, oe]) => s < oe && e > os);
  const claim = (s: number, e: number) => occupied.push([s, e]);

  // 1. Inline code spans `...` (always keep backticks visible)
  const codeRe = /`([^`\n]+)`/g;
  let m: RegExpExecArray | null;
  while ((m = codeRe.exec(lineText)) !== null) {
    const absStart = lineFrom + m.index;
    const absEnd = absStart + m[0].length;
    if (isOccupied(absStart, absEnd)) continue;
    claim(absStart, absEnd);
    out.push({ from: absStart, to: absStart + 1, kind: 'mark', deco: Decoration.mark({ class: 'cm-md-syntax' }) });
    out.push({
      from: absStart + 1,
      to: absEnd - 1,
      kind: 'mark',
      deco: Decoration.mark({ class: 'cm-md-inline-code' }),
    });
    out.push({ from: absEnd - 1, to: absEnd, kind: 'mark', deco: Decoration.mark({ class: 'cm-md-syntax' }) });
  }

  // 2. CrystalMD Wiki links [[target|label]] or [[target]] (always keep raw syntax visible + style pill)
  const wikiRe = /\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/g;
  while ((m = wikiRe.exec(lineText)) !== null) {
    const absStart = lineFrom + m.index;
    const absEnd = absStart + m[0].length;
    if (isOccupied(absStart, absEnd)) continue;
    claim(absStart, absEnd);
    const hasLabel = m[2] !== undefined;
    const labelStart = hasLabel ? absStart + 2 + m[1].length + 1 : absStart + 2;
    const labelEnd = hasLabel ? labelStart + m[2].length : absEnd - 2;
    if (labelEnd > labelStart) {
      out.push({
        from: absStart,
        to: labelStart,
        kind: 'mark',
        deco: Decoration.mark({ class: 'cm-md-syntax' }),
      });
      out.push({
        from: labelStart,
        to: labelEnd,
        kind: 'mark',
        deco: Decoration.mark({
          class: 'cm-md-wikilink-inline',
          attributes: { title: '文档双链 · ⌘/Ctrl+点击 跳转' },
        }),
      });
      out.push({ from: labelEnd, to: absEnd, kind: 'mark', deco: Decoration.mark({ class: 'cm-md-syntax' }) });
    }
  }

  // 3. Inline Markdown links [text](url) (skip images ![alt](url); always keep brackets & url visible)
  const linkRe = /(!?)\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  while ((m = linkRe.exec(lineText)) !== null) {
    if (m[1] === '!') continue;
    const absStart = lineFrom + m.index;
    const absEnd = absStart + m[0].length;
    if (isOccupied(absStart, absEnd)) continue;
    const url = m[3];
    if (!isSafeLinkUrl(url)) continue;
    claim(absStart, absEnd);
    const labelStart = absStart + 1;
    const labelEnd = labelStart + m[2].length;
    out.push({ from: absStart, to: labelStart, kind: 'mark', deco: Decoration.mark({ class: 'cm-md-syntax' }) });
    out.push({
      from: labelStart,
      to: labelEnd,
      kind: 'mark',
      deco: Decoration.mark({ class: 'cm-md-link', attributes: { title: `${url} · ⌘/Ctrl+点击 跳转` } }),
    });
    out.push({ from: labelEnd, to: absEnd, kind: 'mark', deco: Decoration.mark({ class: 'cm-md-syntax' }) });
  }

  // 4. Bare URLs https://...
  const bareUrlRe = /https?:\/\/[^\s<>()]+/g;
  while ((m = bareUrlRe.exec(lineText)) !== null) {
    let url = m[0];
    while (/[.,;:!?'"\]]$/.test(url)) url = url.slice(0, -1);
    const absStart = lineFrom + m.index;
    const absEnd = absStart + url.length;
    if (isOccupied(absStart, absEnd)) continue;
    out.push({
      from: absStart,
      to: absEnd,
      kind: 'mark',
      deco: Decoration.mark({ class: 'cm-md-link', attributes: { title: `${url} · ⌘/Ctrl+点击 打开` } }),
    });
  }

  // Helper for symmetric delimiters: always keep Markdown tokens visible while rendering inner content live
  const applyDelim = (regex: RegExp, delimLen: number, className: string) => {
    while ((m = regex.exec(lineText)) !== null) {
      const absStart = lineFrom + m.index;
      const absEnd = absStart + m[0].length;
      if (isOccupied(absStart, absEnd)) continue;
      if (absEnd - absStart <= delimLen * 2) continue;
      const innerStart = absStart + delimLen;
      const innerEnd = absEnd - delimLen;
      out.push({ from: absStart, to: innerStart, kind: 'mark', deco: Decoration.mark({ class: 'cm-md-syntax' }) });
      out.push({ from: innerStart, to: innerEnd, kind: 'mark', deco: Decoration.mark({ class: className }) });
      out.push({ from: innerEnd, to: absEnd, kind: 'mark', deco: Decoration.mark({ class: 'cm-md-syntax' }) });
      claim(absStart, absEnd);
    }
  };

  // Order: ***bold+italic*** -> **bold** -> *italic* -> ~~strike~~ -> ==highlight==
  applyDelim(/\*\*\*([^*\n]+)\*\*\*/g, 3, 'cm-md-strong cm-md-em');
  applyDelim(/(?<!\*)\*\*([^*\n]+)\*\*(?!\*)/g, 2, 'cm-md-strong');
  applyDelim(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, 1, 'cm-md-em');
  applyDelim(/~~([^~\n]+)~~/g, 2, 'cm-md-strike');
  applyDelim(/==([^=\n]+)==/g, 2, 'cm-md-highlight');
}

function buildInlineDecorations(view: EditorView, isReadOnly: () => boolean): DecorationSet {
  const docText = view.state.doc.toString();
  const fenceInfo = getFenceInfoByLine(docText);
  const tableBlocks = findTableBlocks(view.state, fenceInfo);
  const tableLineSet = new Set<number>();
  const tableHeaderLineSet = new Set<number>();

  for (const tb of tableBlocks) {
    tableHeaderLineSet.add(tb.startLine);
    for (let ln = tb.startLine; ln <= tb.endLine; ln++) {
      tableLineSet.add(ln);
    }
  }

  const soloImageRe = /^(\s*!\[)([^\]]*)(\]\([^)\s]+(?:\s+"[^"]*")?\)\s*)$/;
  const out: DecoEntry[] = [];
  const lineVisited = new Set<number>();

  for (const vr of view.visibleRanges) {
    let pos = vr.from;
    while (pos <= vr.to) {
      const lineObj = view.state.doc.lineAt(pos);
      if (!lineVisited.has(lineObj.number)) {
        lineVisited.add(lineObj.number);
        const lineText = lineObj.text;
        const lineFrom = lineObj.from;
        const lineTo = lineObj.to;
        const fInfo = fenceInfo[lineObj.number - 1] || { inCode: false, role: 'none', lang: '' };

        if (fInfo.inCode) {
          let cls = 'cm-md-codeblock-line';
          if (fInfo.role === 'open') cls += ' cm-md-codeblock-start';
          if (fInfo.role === 'close') cls += ' cm-md-codeblock-end';
          out.push({ from: lineFrom, to: lineFrom, kind: 'line', deco: Decoration.line({ class: cls }) });
          if (fInfo.role === 'open') {
            if (lineTo > lineFrom) {
              out.push({
                from: lineFrom,
                to: lineTo,
                kind: 'mark',
                deco: Decoration.mark({ class: 'cm-md-codeblock-fence' }),
              });
            }
            out.push({
              from: lineTo,
              to: lineTo,
              kind: 'widget',
              deco: Decoration.widget({ widget: new CodeLangBadgeWidget(fInfo.lang), side: 1 }),
            });
          } else if (fInfo.role === 'close' && lineTo > lineFrom) {
            out.push({
              from: lineFrom,
              to: lineTo,
              kind: 'mark',
              deco: Decoration.mark({ class: 'cm-md-codeblock-fence' }),
            });
          }
        } else if (tableLineSet.has(lineObj.number)) {
          // Table source rows remain visible with header/separator/pipe styling
          if (isGfmTableSeparatorLine(lineText)) {
            out.push({
              from: lineFrom,
              to: lineFrom,
              kind: 'line',
              deco: Decoration.line({ class: 'cm-md-table-src-sep' }),
            });
          } else if (tableHeaderLineSet.has(lineObj.number)) {
            out.push({
              from: lineFrom,
              to: lineFrom,
              kind: 'line',
              deco: Decoration.line({ class: 'cm-md-table-src-header' }),
            });
          } else {
            out.push({
              from: lineFrom,
              to: lineFrom,
              kind: 'line',
              deco: Decoration.line({ class: 'cm-md-table-src-row' }),
            });
          }
          for (let i = 0; i < lineText.length; i++) {
            if (lineText[i] === '|' && lineText[i - 1] !== '\\') {
              out.push({
                from: lineFrom + i,
                to: lineFrom + i + 1,
                kind: 'mark',
                deco: Decoration.mark({ class: 'cm-md-table-pipe' }),
              });
            }
          }
          if (!isGfmTableSeparatorLine(lineText)) {
            addInlineMarkdownDecorationsForLine(lineText, lineFrom, out);
          }
        } else if (soloImageRe.test(lineText)) {
          const imgMatch = soloImageRe.exec(lineText);
          if (imgMatch) {
            const urlMatch = /\(([^)\s]+)/.exec(imgMatch[3]);
            if (urlMatch && isSafeImageUrl(urlMatch[1])) {
              const altStart = lineFrom + imgMatch[1].length;
              const altEnd = altStart + imgMatch[2].length;
              out.push({
                from: lineFrom,
                to: altStart,
                kind: 'mark',
                deco: Decoration.mark({ class: 'cm-md-syntax' }),
              });
              if (altEnd > altStart) {
                out.push({
                  from: altStart,
                  to: altEnd,
                  kind: 'mark',
                  deco: Decoration.mark({ class: 'cm-md-image-alt' }),
                });
              }
              out.push({
                from: altEnd,
                to: lineTo,
                kind: 'mark',
                deco: Decoration.mark({ class: 'cm-md-syntax' }),
              });
            }
          }
        } else if (/^\s*(?:---+|===+|\*\*\*+|___+)\s*$/.test(lineText)) {
          // Keep `---` visible while drawing a subtle horizontal rule underneath/across
          out.push({ from: lineFrom, to: lineFrom, kind: 'line', deco: Decoration.line({ class: 'cm-md-hr-line' }) });
          if (lineTo > lineFrom) {
            out.push({ from: lineFrom, to: lineTo, kind: 'mark', deco: Decoration.mark({ class: 'cm-md-syntax' }) });
          }
        } else {
          // Heading line: always keep `#` markers visible and styled softly
          const hMatch = /^(#{1,6})(\s+)(.*)$/.exec(lineText);
          if (hMatch) {
            const level = hMatch[1].length;
            out.push({
              from: lineFrom,
              to: lineFrom,
              kind: 'line',
              deco: Decoration.line({ class: `cm-md-h${level}` }),
            });
            const prefixEnd = lineFrom + hMatch[1].length + hMatch[2].length;
            out.push({
              from: lineFrom,
              to: prefixEnd,
              kind: 'mark',
              deco: Decoration.mark({ class: 'cm-md-syntax' }),
            });
            addInlineMarkdownDecorationsForLine(lineText, lineFrom, out);
          } else {
            // Blockquote: always keep `>` visible and styled softly
            const qMatch = /^(\s*)(>\s?)(.*)$/.exec(lineText);
            if (qMatch) {
              out.push({
                from: lineFrom,
                to: lineFrom,
                kind: 'line',
                deco: Decoration.line({ class: 'cm-md-blockquote-line' }),
              });
              const qStart = lineFrom + qMatch[1].length;
              const qEnd = qStart + qMatch[2].length;
              out.push({ from: qStart, to: qEnd, kind: 'mark', deco: Decoration.mark({ class: 'cm-md-syntax' }) });
            }

            // Task checkbox: keep `- [ ]` / `- [x]` source visible + attach interactive checkbox widget
            const taskMatch = /^(\s*(?:>\s?)*\s*)([-*+]\s+)(\[( |x|X)\])(\s?)(.*)$/.exec(lineText);
            if (taskMatch) {
              const checked = taskMatch[4].toLowerCase() === 'x';
              const markerStart = lineFrom + taskMatch[1].length;
              const bracketStart = markerStart + taskMatch[2].length;
              const bracketEnd = bracketStart + taskMatch[3].length;
              out.push({
                from: markerStart,
                to: markerStart,
                kind: 'widget',
                deco: Decoration.widget({
                  widget: new TaskCheckboxWidget(checked, bracketStart, bracketEnd, !isReadOnly()),
                  side: -1,
                }),
              });
              out.push({
                from: markerStart,
                to: bracketStart,
                kind: 'mark',
                deco: Decoration.mark({ class: 'cm-md-list-marker' }),
              });
              out.push({
                from: bracketStart,
                to: bracketEnd,
                kind: 'mark',
                deco: Decoration.mark({ class: 'cm-md-syntax' }),
              });
              if (checked && bracketEnd + taskMatch[5].length < lineTo) {
                out.push({
                  from: bracketEnd + taskMatch[5].length,
                  to: lineTo,
                  kind: 'mark',
                  deco: Decoration.mark({ class: 'cm-md-task-done' }),
                });
              }
            } else {
              // Keep unordered/ordered list markers visible and tinted
              const ulMatch = /^(\s*(?:>\s?)*\s*)([-*+])(\s+)/.exec(lineText);
              if (ulMatch) {
                const bulletStart = lineFrom + ulMatch[1].length;
                const bulletEnd = bulletStart + 1;
                out.push({
                  from: bulletStart,
                  to: bulletEnd,
                  kind: 'mark',
                  deco: Decoration.mark({ class: 'cm-md-list-marker' }),
                });
              } else {
                const olMatch = /^(\s*(?:>\s?)*\s*)(\d+\.)(\s+)/.exec(lineText);
                if (olMatch) {
                  const numStart = lineFrom + olMatch[1].length;
                  const numEnd = numStart + olMatch[2].length;
                  out.push({
                    from: numStart,
                    to: numEnd,
                    kind: 'mark',
                    deco: Decoration.mark({ class: 'cm-md-list-marker' }),
                  });
                }
              }
            }

            addInlineMarkdownDecorationsForLine(lineText, lineFrom, out);
          }
        }
      }
      if (lineObj.to >= vr.to) break;
      pos = lineObj.to + 1;
    }
  }

  // Sort strictly by (from, kind order, startSide, to) — CM6 RangeSetBuilder requirement
  const kindOrder = { line: 0, widget: 1, mark: 2, replace: 3 };
  out.sort((a, b) => {
    if (a.from !== b.from) return a.from - b.from;
    if (a.kind !== b.kind && (a.kind === 'line' || b.kind === 'line')) {
      return kindOrder[a.kind] - kindOrder[b.kind];
    }
    if (a.deco.startSide !== b.deco.startSide) return a.deco.startSide - b.deco.startSide;
    return a.to - b.to;
  });

  const builder = new RangeSetBuilder<Decoration>();
  for (const item of out) {
    if (item.from < 0 || item.to > view.state.doc.length || item.from > item.to) continue;
    try {
      builder.add(item.from, item.to, item.deco);
    } catch {
      // Skip conflicting decoration cleanly without breaking editing
    }
  }
  return builder.finish();
}

function createInlinePlugin(isReadOnly: () => boolean) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildInlineDecorations(view, isReadOnly);
      }
      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.transactions.some((tr) => tr.effects.some((e) => e.is(refreshDecorationsEffect)))
        ) {
          this.decorations = buildInlineDecorations(update.view, isReadOnly);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}

function applyTextEdit(view: EditorView, result: TextEditResult) {
  const prevDoc = view.state.doc.toString();
  if (result.text === prevDoc) {
    view.dispatch({
      selection: { anchor: result.selectionStart, head: result.selectionEnd },
    });
    view.focus();
    return;
  }
  // Compute minimal diff range so CM6 history stays fast and accurate
  let start = 0;
  while (
    start < prevDoc.length &&
    start < result.text.length &&
    prevDoc.charCodeAt(start) === result.text.charCodeAt(start)
  ) {
    start++;
  }
  let prevEnd = prevDoc.length;
  let nextEnd = result.text.length;
  while (
    prevEnd > start &&
    nextEnd > start &&
    prevDoc.charCodeAt(prevEnd - 1) === result.text.charCodeAt(nextEnd - 1)
  ) {
    prevEnd--;
    nextEnd--;
  }
  view.dispatch({
    changes: { from: start, to: prevEnd, insert: result.text.slice(start, nextEnd) },
    selection: { anchor: result.selectionStart, head: result.selectionEnd },
    userEvent: 'input',
  });
  view.focus();
}

export const LiveMarkdownSourceEditor = forwardRef<LiveMarkdownSourceEditorHandle, LiveMarkdownSourceEditorProps>(
  function LiveMarkdownSourceEditor(
    {
      docKey,
      docFilePath,
      value,
      canEdit = true,
      showLineNumbers,
      isFullscreen = false,
      editorZoom = 100,
      previewCollapsed = false,
      isMacPlatform,
      placeholder = '在此输入 Markdown 源码，支持 # 标题、**加粗**、==高亮==、[[双链]] 原地实时渲染...',
      formatPainterActive = false,
      onFormatPainterMouseUp,
      onTableContextMenu,
      onChange,
      onStatusChange,
      onNavigateLink,
      onUploadImage,
      onTriggerImagePicker,
      onRequestSave,
    },
    ref
  ) {
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const [modPressed, setModPressed] = useState(false);

    const callbacksRef = useRef<EditorCallbacks>({
      onChange,
      onStatusChange,
      onNavigateLink,
      onUploadImage,
      onTriggerImagePicker,
      onRequestSave,
      onFormatPainterMouseUp,
      onTableContextMenu,
    });
    callbacksRef.current = {
      onChange,
      onStatusChange,
      onNavigateLink,
      onUploadImage,
      onTriggerImagePicker,
      onRequestSave,
      onFormatPainterMouseUp,
      onTableContextMenu,
    };

    const docFilePathRef = useRef<string | null>(docFilePath);
    docFilePathRef.current = docFilePath;
    const canEditRef = useRef(canEdit);
    canEditRef.current = canEdit;
    const isMacRef = useRef(isMacPlatform);
    isMacRef.current = isMacPlatform;
    const placeholderRef = useRef(placeholder);
    placeholderRef.current = placeholder;
    const showLineNumbersRef = useRef(showLineNumbers);
    showLineNumbersRef.current = showLineNumbers;

    const lineNumbersCompartmentRef = useRef(new Compartment());
    const editableCompartmentRef = useRef(new Compartment());

    const emitStatus = (state: EditorState) => {
      const cb = callbacksRef.current.onStatusChange;
      if (!cb) return;
      const docText = state.doc.toString();
      const sel = state.selection.main;
      cb({
        formats: detectActiveMarkdownFormats(docText, sel.from, sel.to),
        cursor: getCursorPosition(docText, sel.from, sel.to),
        history: {
          canUndo: undoDepth(state) > 0,
          canRedo: redoDepth(state) > 0,
        },
        tableState: getSourceTableState(docText, sel.head),
      });
    };

    const buildLineNumberExtension = (enabled: boolean): Extension => {
      if (!enabled) return [];
      return [
        lineNumbers({
          domEventHandlers: {
            mousedown(view, line, event) {
              if ((event as MouseEvent).button !== 0) return false;
              event.preventDefault();
              view.dispatch({ selection: { anchor: line.from } });
              view.focus();
              return true;
            },
          },
        }),
        highlightActiveLineGutter(),
      ];
    };

    const buildEditableExtension = (editable: boolean): Extension => [
      EditorState.readOnly.of(!editable),
      EditorView.editable.of(editable),
    ];

    const createEditorState = (initialDoc: string): EditorState => {
      const getCallbacks = () => callbacksRef.current;
      const getDocFilePath = () => docFilePathRef.current;
      const isReadOnly = () => !canEditRef.current;

      const blockField = createBlockField(getCallbacks, getDocFilePath);
      const inlinePlugin = createInlinePlugin(isReadOnly);

      return EditorState.create({
        doc: initialDoc,
        extensions: [
          markdown({ base: markdownLanguage, extensions: [GFM] }),
          history(),
          drawSelection(),
          highlightActiveLine(),
          EditorView.lineWrapping,
          cmPlaceholder(placeholderRef.current),
          lineNumbersCompartmentRef.current.of(buildLineNumberExtension(showLineNumbersRef.current)),
          editableCompartmentRef.current.of(buildEditableExtension(canEditRef.current)),
          blockField,
          inlinePlugin,
          agentHighlightField,
          keymap.of([
            {
              key: 'Mod-z',
              run: (v) => {
                if (!canEditRef.current) return false;
                return cmUndo(v);
              },
            },
            {
              key: 'Mod-Shift-z',
              run: (v) => {
                if (!canEditRef.current) return false;
                return cmRedo(v);
              },
            },
            {
              key: 'Ctrl-y',
              run: (v) => {
                if (isMacRef.current || !canEditRef.current) return false;
                return cmRedo(v);
              },
            },
            {
              key: 'Tab',
              run: (v) => {
                if (!canEditRef.current) return false;
                const docText = v.state.doc.toString();
                const sel = v.state.selection.main;
                if (findGfmTableAtOffset(docText, sel.head)) {
                  const nav = navigateGfmTableCell(docText, sel.head, 'next');
                  if (nav) {
                    applyTextEdit(v, nav);
                    return true;
                  }
                }
                applyTextEdit(v, indentMarkdownLines(docText, sel.from, sel.to, 'indent'));
                return true;
              },
            },
            {
              key: 'Shift-Tab',
              run: (v) => {
                if (!canEditRef.current) return false;
                const docText = v.state.doc.toString();
                const sel = v.state.selection.main;
                if (findGfmTableAtOffset(docText, sel.head)) {
                  const nav = navigateGfmTableCell(docText, sel.head, 'prev');
                  if (nav) {
                    applyTextEdit(v, nav);
                    return true;
                  }
                }
                applyTextEdit(v, indentMarkdownLines(docText, sel.from, sel.to, 'outdent'));
                return true;
              },
            },
            {
              key: 'Mod-Enter',
              run: (v) => {
                if (!canEditRef.current) return false;
                const docText = v.state.doc.toString();
                const sel = v.state.selection.main;
                if (!findGfmTableAtOffset(docText, sel.head)) return false;
                const res = applyGfmTableAction(docText, sel.from, sel.to, 'addRowAfter');
                if (res?.edit) {
                  applyTextEdit(v, res.edit);
                  return true;
                }
                return false;
              },
            },
            {
              key: 'Enter',
              run: (v) => {
                if (!canEditRef.current) return false;
                const sel = v.state.selection.main;
                if (!sel.empty) return false;
                const next = continueMarkdownListOnEnter(v.state.doc.toString(), sel.from);
                if (!next) return false;
                applyTextEdit(v, next);
                return true;
              },
            },
            ...defaultKeymap,
          ]),
          EditorView.domEventHandlers({
            keydown(event, view) {
              if (isSaveShortcutEvent(event)) {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) {
                  callbacksRef.current.onRequestSave?.();
                }
                return true;
              }
              if (event.isComposing) return false;
              if (!canEditRef.current) return false;
              const action = matchMarkdownShortcut(event);
              if (!action) return false;

              event.preventDefault();
              event.stopPropagation();
              const docText = view.state.doc.toString();
              const sel = view.state.selection.main;
              switch (action.type) {
                case 'bold':
                  applyTextEdit(view, toggleInlineFormat(docText, sel.from, sel.to, '**', '加粗文本'));
                  break;
                case 'italic':
                  applyTextEdit(view, toggleInlineFormat(docText, sel.from, sel.to, '*', '斜体文本'));
                  break;
                case 'strike':
                  applyTextEdit(view, toggleInlineFormat(docText, sel.from, sel.to, '~~', '删除文本'));
                  break;
                case 'highlight':
                  applyTextEdit(view, toggleInlineFormat(docText, sel.from, sel.to, '==', '高亮内容'));
                  break;
                case 'code':
                  applyTextEdit(view, toggleInlineFormat(docText, sel.from, sel.to, '`', 'code'));
                  break;
                case 'bulletList':
                  applyTextEdit(view, toggleLinePrefix(docText, sel.from, sel.to, 'bullet'));
                  break;
                case 'orderedList':
                  applyTextEdit(view, toggleLinePrefix(docText, sel.from, sel.to, 'ordered'));
                  break;
                case 'taskList':
                  applyTextEdit(view, toggleLinePrefix(docText, sel.from, sel.to, 'task'));
                  break;
                case 'blockquote':
                  applyTextEdit(view, toggleLinePrefix(docText, sel.from, sel.to, 'quote'));
                  break;
                case 'codeBlock':
                  applyTextEdit(view, toggleCodeBlock(docText, sel.from, sel.to));
                  break;
                case 'table':
                  applyTextEdit(
                    view,
                    insertBlockSnippet(docText, sel.from, sel.to, generateMarkdownTableSnippet(3, 3))
                  );
                  break;
                case 'hr':
                  applyTextEdit(view, insertBlockSnippet(docText, sel.from, sel.to, '---'));
                  break;
                case 'image':
                  callbacksRef.current.onTriggerImagePicker?.();
                  break;
                case 'heading':
                  applyTextEdit(
                    view,
                    setHeadingLevel(
                      docText,
                      sel.from,
                      sel.to,
                      action.level === 0 ? 'p' : (`h${action.level}` as HeadingLevelValue)
                    )
                  );
                  break;
              }
              return true;
            },
            mousedown(event, view) {
              if (event.button !== 0) return false;
              if (!event.metaKey && !event.ctrlKey && canEditRef.current) return false;
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos === null) return false;
              const target = findLinkTargetAtOffset(view.state.doc.toString(), pos);
              if (!target) return false;
              event.preventDefault();
              event.stopPropagation();
              callbacksRef.current.onNavigateLink?.(target);
              return true;
            },
            contextmenu(event, view) {
              if (!canEditRef.current || event.shiftKey) return false;
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos === null) return false;
              const docText = view.state.doc.toString();
              if (!findGfmTableAtOffset(docText, pos)) return false;
              const sel = view.state.selection.main;
              if (pos < sel.from || pos > sel.to) {
                view.dispatch({ selection: { anchor: pos } });
              }
              event.preventDefault();
              event.stopPropagation();
              callbacksRef.current.onTableContextMenu?.({ x: event.clientX, y: event.clientY });
              return true;
            },
            paste(event) {
              if (!canEditRef.current) return false;
              const items = event.clipboardData?.items;
              if (items) {
                for (const item of items) {
                  if (item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (file) {
                      event.preventDefault();
                      callbacksRef.current.onUploadImage?.(file);
                      return true;
                    }
                  }
                }
              }
              return false;
            },
            drop(event) {
              if (!canEditRef.current) return false;
              const files = event.dataTransfer?.files;
              if (!files) return false;
              const img = Array.from(files).find((f) => f.type.startsWith('image/'));
              if (img) {
                event.preventDefault();
                callbacksRef.current.onUploadImage?.(img);
                return true;
              }
              return false;
            },
          }),
          EditorView.updateListener.of((update) => {
            const isExternal = update.transactions.some((tr) => tr.annotation(externalSyncAnnotation));
            if (update.docChanged && !isExternal) {
              callbacksRef.current.onChange(update.state.doc.toString());
            }
            if (update.docChanged || update.selectionSet || update.focusChanged) {
              emitStatus(update.state);
            }
          }),
        ],
      });
    };

    // Mount EditorView once
    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      const view = new EditorView({
        state: createEditorState(value),
        parent: host,
      });
      viewRef.current = view;
      emitStatus(view.state);

      return () => {
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Track Meta/Control key state for subtle cursor affordance on links
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Meta' || e.key === 'Control') setModPressed(true);
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.key === 'Meta' || e.key === 'Control') setModPressed(false);
      };
      const onBlur = () => setModPressed(false);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
      };
    }, []);

    // Trigger format painter application on mouseup after dragging/clicking inside the source editor
    useEffect(() => {
      if (!formatPainterActive) return;
      const host = hostRef.current;
      if (!host) return;
      let startedInHost = false;
      let rafId: number | null = null;

      const onMouseDown = (e: MouseEvent) => {
        if (e.button !== 0) return;
        startedInHost = true;
      };
      const onMouseUp = () => {
        if (!startedInHost) return;
        startedInHost = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = null;
          callbacksRef.current.onFormatPainterMouseUp?.();
        });
      };

      host.addEventListener('mousedown', onMouseDown);
      window.addEventListener('mouseup', onMouseUp);
      return () => {
        host.removeEventListener('mousedown', onMouseDown);
        window.removeEventListener('mouseup', onMouseUp);
        if (rafId !== null) cancelAnimationFrame(rafId);
      };
    }, [formatPainterActive]);

    // Reset state (and undo stack) when switching documents
    const prevDocKeyRef = useRef(docKey);
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (prevDocKeyRef.current !== docKey) {
        prevDocKeyRef.current = docKey;
        const nextState = createEditorState(value);
        view.setState(nextState);
        emitStatus(nextState);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [docKey]);

    // Refresh image preview URLs when filePath changes (e.g. Save As)
    const prevFilePathRef = useRef(docFilePath);
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (prevFilePathRef.current !== docFilePath) {
        prevFilePathRef.current = docFilePath;
        view.dispatch({ effects: refreshDecorationsEffect.of(null) });
      }
    }, [docFilePath]);

    // Sync external value changes without clobbering cursor or marking doc dirty
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const current = view.state.doc.toString();
      if (value === current) return;
      const sel = view.state.selection.main;
      const safeAnchor = Math.min(sel.anchor, value.length);
      const safeHead = Math.min(sel.head, value.length);
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
        selection: { anchor: safeAnchor, head: safeHead },
        annotations: externalSyncAnnotation.of(true),
      });
    }, [value]);

    // Reconfigure line numbers
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: lineNumbersCompartmentRef.current.reconfigure(buildLineNumberExtension(showLineNumbers)),
      });
      view.requestMeasure();
    }, [showLineNumbers]);

    // Reconfigure editability
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: [
          editableCompartmentRef.current.reconfigure(buildEditableExtension(canEdit)),
          refreshDecorationsEffect.of(null),
        ],
      });
    }, [canEdit]);

    // Re-measure when zoom/layout changes so gutter aligns pixel-accurately
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const raf = requestAnimationFrame(() => view.requestMeasure());
      return () => cancelAnimationFrame(raf);
    }, [editorZoom, previewCollapsed, isFullscreen]);

    useImperativeHandle(
      ref,
      () => ({
        focus() {
          viewRef.current?.focus();
        },
        undo() {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          cmUndo(view);
          view.focus();
        },
        redo() {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          cmRedo(view);
          view.focus();
        },
        canUndo() {
          const view = viewRef.current;
          return Boolean(view && undoDepth(view.state) > 0);
        },
        canRedo() {
          const view = viewRef.current;
          return Boolean(view && redoDepth(view.state) > 0);
        },
        toggleInline(marker, placeholderText) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          const sel = view.state.selection.main;
          applyTextEdit(view, toggleInlineFormat(view.state.doc.toString(), sel.from, sel.to, marker, placeholderText));
        },
        toggleLinePrefix(kind) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          const sel = view.state.selection.main;
          applyTextEdit(view, toggleLinePrefix(view.state.doc.toString(), sel.from, sel.to, kind));
        },
        setHeading(level) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          const sel = view.state.selection.main;
          applyTextEdit(view, setHeadingLevel(view.state.doc.toString(), sel.from, sel.to, level));
        },
        toggleCodeBlock(placeholderText) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          const sel = view.state.selection.main;
          applyTextEdit(view, toggleCodeBlock(view.state.doc.toString(), sel.from, sel.to, placeholderText));
        },
        insertBlock(blockText) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          const sel = view.state.selection.main;
          applyTextEdit(view, insertBlockSnippet(view.state.doc.toString(), sel.from, sel.to, blockText));
        },
        insertText(text) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          const sel = view.state.selection.main;
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: text },
            selection: { anchor: sel.from + text.length },
            userEvent: 'input',
          });
          view.focus();
        },
        jumpToLine(lineNumber) {
          const view = viewRef.current;
          if (!view) return;
          const clamped = Math.max(1, Math.min(view.state.doc.lines, Math.floor(lineNumber)));
          const lineObj = view.state.doc.line(clamped);
          view.dispatch({
            selection: { anchor: lineObj.from },
            effects: EditorView.scrollIntoView(lineObj.from, { y: 'center' }),
          });
          view.focus();
        },
        jumpToOffset(offset) {
          const view = viewRef.current;
          if (!view) return;
          const safe = Math.max(0, Math.min(view.state.doc.length, Math.floor(offset)));
          view.dispatch({
            selection: { anchor: safe },
            effects: EditorView.scrollIntoView(safe, { y: 'center' }),
          });
          view.focus();
        },
        captureFormatPainter() {
          const view = viewRef.current;
          if (!view) return { ok: false, reason: 'no_selection' };
          const sel = view.state.selection.main;
          return extractFormatPainterSnapshot(view.state.doc.toString(), sel.from, sel.to);
        },
        applyFormatPainter(snapshot) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return false;
          const sel = view.state.selection.main;
          if (sel.from === sel.to && !hasBlockFormat(snapshot)) return false;
          const result = applyFormatPainterSnapshot(view.state.doc.toString(), sel.from, sel.to, snapshot);
          applyTextEdit(view, result);
          return true;
        },
        runTableAction(action) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return { ok: false };
          const sel = view.state.selection.main;
          const result = applyGfmTableAction(view.state.doc.toString(), sel.from, sel.to, action);
          if (!result) return { ok: false };
          if (result.edit) {
            applyTextEdit(view, result.edit);
          }
          return { ok: true, copiedText: result.copiedText, message: result.message };
        },
        insertTableGrid(rows, cols) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          const sel = view.state.selection.main;
          const snippet = generateMarkdownTableSnippet(rows, cols);
          const edit = insertBlockSnippet(view.state.doc.toString(), sel.from, sel.to, snippet);
          // Move caret directly inside first header cell or first body cell for instant typing
          const tableLoc = findGfmTableAtOffset(edit.text, edit.selectionStart);
          if (tableLoc) {
            const firstBodyOffset = edit.text.indexOf('\n', tableLoc.from);
            const sepEndOffset = firstBodyOffset >= 0 ? edit.text.indexOf('\n', firstBodyOffset + 1) : -1;
            const targetOffset = sepEndOffset >= 0 && rows > 1 ? sepEndOffset + 1 : tableLoc.from;
            const firstPipe = edit.text.indexOf('|', targetOffset);
            const caretPos = firstPipe >= 0 ? Math.min(edit.text.length, firstPipe + 2) : edit.selectionStart;
            applyTextEdit(view, { text: edit.text, selectionStart: caretPos, selectionEnd: caretPos });
            return;
          }
          applyTextEdit(view, edit);
        },
        requestMeasure() {
          viewRef.current?.requestMeasure();
        },
        getSelectionSnapshot() {
          const view = viewRef.current;
          if (!view) return null;
          const doc = view.state.doc;
          const sel = view.state.selection.main;
          const selectedText = doc.sliceString(sel.from, sel.to);
          const line = doc.lineAt(sel.head);
          const contextBefore = doc.sliceString(Math.max(0, sel.from - 240), sel.from);
          const contextAfter = doc.sliceString(sel.to, Math.min(doc.length, sel.to + 240));
          return {
            from: sel.from,
            to: sel.to,
            selectedText,
            hasSelection: sel.to > sel.from,
            cursorLine: line.number,
            contextBefore,
            contextAfter,
          };
        },
        applyAgentEdit({ action, markdown: mdText, position = 'cursor', expectedSelection }) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) {
            return { ok: false, error: '当前源码编辑器不可编辑' };
          }
          const doc = view.state.doc;
          const prevContent = doc.toString();
          const sel = view.state.selection.main;

          if (action === 'replace_selection') {
            if (sel.to <= sel.from) {
              return { ok: false, error: '当前没有选中文本，无法执行 replace_selection；请先让用户选中文本或改用 insert_at_cursor。' };
            }
            const currentSelected = doc.sliceString(sel.from, sel.to);
            if (expectedSelection !== undefined && currentSelected !== expectedSelection) {
              return {
                ok: false,
                error: '选区在操作期间已发生变化，已取消替换以防误覆盖。请重新调用 get_editor_context 获取最新选区。',
              };
            }
            const insertFrom = sel.from;
            const insertTo = insertFrom + mdText.length;
            view.dispatch({
              changes: { from: sel.from, to: sel.to, insert: mdText },
              selection: { anchor: insertFrom, head: insertTo },
              effects: [
                setAgentHighlightEffect.of({ from: insertFrom, to: insertTo }),
                EditorView.scrollIntoView(insertFrom, { y: 'center' }),
              ],
              userEvent: 'input.agent',
            });
            view.focus();
            return {
              ok: true,
              oldText: currentSelected,
              newText: mdText,
              prevContent,
              prevSelectionFrom: sel.from,
              prevSelectionTo: sel.to,
              range: { from: insertFrom, to: insertTo },
            };
          }

          // insert_at_cursor
          const targetPos = position === 'end' ? doc.length : sel.to;
          const insertText = position === 'end' && prevContent.length > 0 && !prevContent.endsWith('\n')
            ? `\n\n${mdText}`
            : mdText;
          const insertFrom = targetPos;
          const insertTo = insertFrom + insertText.length;
          view.dispatch({
            changes: { from: targetPos, to: targetPos, insert: insertText },
            selection: { anchor: insertFrom, head: insertTo },
            effects: [
              setAgentHighlightEffect.of({ from: insertFrom, to: insertTo }),
              EditorView.scrollIntoView(insertFrom, { y: 'center' }),
            ],
            userEvent: 'input.agent',
          });
          view.focus();
          return {
            ok: true,
            oldText: '',
            newText: insertText,
            prevContent,
            prevSelectionFrom: sel.from,
            prevSelectionTo: sel.to,
            range: { from: insertFrom, to: insertTo },
          };
        },
        clearAgentHighlight() {
          const view = viewRef.current;
          if (!view) return;
          view.dispatch({
            effects: setAgentHighlightEffect.of(null),
          });
        },
        revertAgentEdit(prevContent, prevFrom, prevTo) {
          const view = viewRef.current;
          if (!view || !canEditRef.current) return;
          const currentLen = view.state.doc.length;
          const nextAnchor = Math.max(0, Math.min(prevContent.length, prevFrom ?? 0));
          const nextHead = Math.max(nextAnchor, Math.min(prevContent.length, prevTo ?? nextAnchor));
          view.dispatch({
            changes: { from: 0, to: currentLen, insert: prevContent },
            selection: { anchor: nextAnchor, head: nextHead },
            effects: [
              setAgentHighlightEffect.of(null),
              EditorView.scrollIntoView(nextAnchor, { y: 'center' }),
            ],
            userEvent: 'undo.agent',
          });
          view.focus();
        },
      }),
      []
    );

    return (
      <div
        ref={hostRef}
        className={`lj-live-cm-host ${isFullscreen ? 'lj-live-cm-fullscreen' : ''} ${
          modPressed ? 'lj-mod-key-pressed' : ''
        } ${formatPainterActive ? 'lj-format-painter-active' : ''}`}
        data-live-markdown-editor="true"
      />
    );
  }
);

export { EMPTY_ACTIVE_FORMATS, EMPTY_TABLE_STATE, INITIAL_CURSOR_POSITION };
