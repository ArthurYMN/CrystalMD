import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import { Fragment, Schema, Slice, type Node as PmNode } from '@tiptap/pm/model';
import { EditorState, Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, EditorView } from '@tiptap/pm/view';
import { history, redo, redoDepth, undo, undoDepth } from '@tiptap/pm/history';
import { keymap } from '@tiptap/pm/keymap';
import { baseKeymap, splitBlock } from '@tiptap/pm/commands';
import {
  analyzeMarkdownSource,
  computeEnterContinuation,
  computeTabIndent,
  findLinkAtOffset,
  pmPosToRawOffset,
  rawOffsetToPmPos,
  type SourceLinkMatch,
} from '../utils/markdownSource.js';
import { matchMarkdownShortcut, type MarkdownShortcutAction } from '../utils/shortcuts.js';

export interface SourceLineMetric {
  top: number;
  height: number;
  labelOffsetTop: number;
}

export interface SourceSelectionInfo {
  start: number;
  end: number;
  lineIndex: number;
  col: number;
}

export interface MarkdownSourceEditorHandle {
  focus: () => void;
  undo: () => void;
  redo: () => void;
  getSelectionOffsets: () => { start: number; end: number };
  setSelectionOffsets: (start: number, end: number, scrollIntoView?: boolean) => void;
  replaceContent: (nextContent: string, nextStart: number, nextEnd: number) => void;
  scrollToLine: (lineIndex: number, flash?: boolean) => void;
}

export interface MarkdownSourceEditorProps {
  tabId: string;
  value: string;
  isMac: boolean;
  isFullscreen: boolean;
  placeholder?: string;
  editorZoom: number;
  onChange: (nextContent: string) => void;
  onSelectionChange?: (info: SourceSelectionInfo) => void;
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  onLineMetricsChange?: (metrics: SourceLineMetric[]) => void;
  onShortcutAction?: (action: MarkdownShortcutAction) => void;
  onPasteImage?: (file: File) => void;
  onOpenLink?: (link: SourceLinkMatch) => void;
}

const sourceSchema = new Schema({
  nodes: {
    doc: {
      content: 'line+',
    },
    line: {
      content: 'text*',
      toDOM: () => ['div', { class: 'lj-src-line' }, 0],
      parseDOM: [{ tag: 'div' }, { tag: 'p' }],
    },
    text: {},
  },
});

const EXTERNAL_SYNC_META = 'crystal-src-external-sync';
const DECO_PLUGIN_KEY = new PluginKey<{ activeLine: number; decos: DecorationSet }>(
  'crystal-md-source-deco'
);

const WRAP_PAIRS: Record<string, [string, string]> = {
  '*': ['*', '*'],
  '_': ['_', '_'],
  '`': ['`', '`'],
  '~': ['~', '~'],
  '=': ['=', '='],
  '[': ['[', ']'],
  '(': ['(', ')'],
};

function getDocLines(doc: PmNode): string[] {
  const lines: string[] = [];
  doc.forEach((node) => {
    lines.push(node.textContent);
  });
  return lines.length > 0 ? lines : [''];
}

function docToMarkdown(doc: PmNode): string {
  return getDocLines(doc).join('\n');
}

function createLinesFragment(text: string): Fragment {
  const rawLines = text.split(/\r\n|\r|\n/);
  const nodes = rawLines.map((ln) =>
    ln.length > 0
      ? sourceSchema.nodes.line.create(null, sourceSchema.text(ln))
      : sourceSchema.nodes.line.create()
  );
  return Fragment.from(nodes.length > 0 ? nodes : [sourceSchema.nodes.line.create()]);
}

function createDocFromMarkdown(text: string): PmNode {
  return sourceSchema.nodes.doc.create(null, createLinesFragment(text));
}

function getActiveLineIndex(state: EditorState): number {
  const { $head } = state.selection;
  return Math.max(0, Math.min(state.doc.childCount - 1, $head.index(0)));
}

function getSelectionInfo(state: EditorState): SourceSelectionInfo {
  const lines = getDocLines(state.doc);
  const start = pmPosToRawOffset(lines, state.selection.from);
  const end = pmPosToRawOffset(lines, state.selection.to);
  const lineIndex = getActiveLineIndex(state);
  const lineStartOffset = lines
    .slice(0, lineIndex)
    .reduce((sum, ln) => sum + ln.length + 1, 0);
  const col = Math.max(1, start - lineStartOffset + 1);
  return { start, end, lineIndex, col };
}

function buildSourceDecorations(
  doc: PmNode,
  activeLine: number,
  placeholder: string
): DecorationSet {
  const lines = getDocLines(doc);
  const analysis = analyzeMarkdownSource(lines);
  const isSingleEmpty = lines.length === 1 && lines[0].length === 0;
  const decorations: Decoration[] = [];

  let pos = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i);
    const info = analysis[i];
    const lineClasses: string[] = [];
    if (info?.blockClass) lineClasses.push(info.blockClass);
    if (i === activeLine) lineClasses.push('lj-src-line-active');
    if (isSingleEmpty && i === 0) lineClasses.push('lj-src-empty');

    const attrs: Record<string, string> = {};
    if (lineClasses.length > 0) {
      attrs.class = lineClasses.join(' ');
    }
    if (isSingleEmpty && i === 0 && placeholder) {
      attrs['data-placeholder'] = placeholder;
    }
    if (Object.keys(attrs).length > 0) {
      decorations.push(Decoration.node(pos, pos + node.nodeSize, attrs));
    }

    if (info && info.tokens.length > 0 && node.textContent.length > 0) {
      const textLen = node.textContent.length;
      const contentStart = pos + 1;
      for (const tok of info.tokens) {
        const from = Math.max(0, Math.min(textLen, tok.from));
        const to = Math.max(from, Math.min(textLen, tok.to));
        if (to > from) {
          decorations.push(
            Decoration.inline(contentStart + from, contentStart + to, {
              class: tok.className,
            })
          );
        }
      }
    }

    pos += node.nodeSize;
  }

  return DecorationSet.create(doc, decorations);
}

/**
 * Apply a minimal common-prefix/common-suffix diff transaction so undo history,
 * scroll position, and selection stay clean when programmatic edits run.
 */
function createMinimalReplaceTransaction(
  state: EditorState,
  nextContent: string,
  nextStart: number,
  nextEnd: number
): Transaction {
  const prevLines = getDocLines(state.doc);
  const prevContent = prevLines.join('\n');
  const nextLines = nextContent.split('\n');

  let tr = state.tr;

  if (prevContent !== nextContent) {
    let prefix = 0;
    const minLen = Math.min(prevContent.length, nextContent.length);
    while (prefix < minLen && prevContent[prefix] === nextContent[prefix]) {
      prefix++;
    }

    let suffix = 0;
    while (
      suffix < minLen - prefix &&
      prevContent[prevContent.length - 1 - suffix] ===
        nextContent[nextContent.length - 1 - suffix]
    ) {
      suffix++;
    }

    const fromRaw = prefix;
    const toRaw = prevContent.length - suffix;
    const insertedRaw = nextContent.slice(prefix, nextContent.length - suffix);

    const fromPm = rawOffsetToPmPos(prevLines, fromRaw);
    const toPm = rawOffsetToPmPos(prevLines, toRaw);

    if (insertedRaw.includes('\n')) {
      const slice = new Slice(createLinesFragment(insertedRaw), 1, 1);
      tr = tr.replaceRange(fromPm, toPm, slice);
    } else if (insertedRaw.length > 0) {
      tr = tr.insertText(insertedRaw, fromPm, toPm);
    } else {
      tr = tr.delete(fromPm, toPm);
    }
  }

  const maxPos = Math.max(1, tr.doc.content.size - 1);
  const anchorPm = Math.max(1, Math.min(maxPos, rawOffsetToPmPos(nextLines, nextStart)));
  const headPm = Math.max(1, Math.min(maxPos, rawOffsetToPmPos(nextLines, nextEnd)));
  tr = tr.setSelection(TextSelection.create(tr.doc, anchorPm, headPm));
  return tr;
}

export const MarkdownSourceEditor = forwardRef<
  MarkdownSourceEditorHandle,
  MarkdownSourceEditorProps
>(
  (
    {
      tabId,
      value,
      isMac,
      isFullscreen,
      placeholder = '在此输入 Markdown 源码，支持 # 标题、**加粗**、==高亮==、[[双链]] 原地实时渲染...',
      editorZoom,
      onChange,
      onSelectionChange,
      onHistoryChange,
      onLineMetricsChange,
      onShortcutAction,
      onPasteImage,
      onOpenLink,
    },
    ref
  ) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const prevTabIdRef = useRef(tabId);
    const placeholderRef = useRef(placeholder);
    placeholderRef.current = placeholder;
    const isMacRef = useRef(isMac);
    isMacRef.current = isMac;

    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const onSelectionChangeRef = useRef(onSelectionChange);
    onSelectionChangeRef.current = onSelectionChange;
    const onHistoryChangeRef = useRef(onHistoryChange);
    onHistoryChangeRef.current = onHistoryChange;
    const onLineMetricsChangeRef = useRef(onLineMetricsChange);
    onLineMetricsChangeRef.current = onLineMetricsChange;
    const onShortcutActionRef = useRef(onShortcutAction);
    onShortcutActionRef.current = onShortcutAction;
    const onPasteImageRef = useRef(onPasteImage);
    onPasteImageRef.current = onPasteImage;
    const onOpenLinkRef = useRef(onOpenLink);
    onOpenLinkRef.current = onOpenLink;

    const lastHistoryRef = useRef({ canUndo: false, canRedo: false });
    const lastMetricsRef = useRef<SourceLineMetric[]>([]);

    const emitHistoryState = useCallback((state: EditorState) => {
      const canUndo = undoDepth(state) > 0;
      const canRedo = redoDepth(state) > 0;
      if (
        lastHistoryRef.current.canUndo !== canUndo ||
        lastHistoryRef.current.canRedo !== canRedo
      ) {
        lastHistoryRef.current = { canUndo, canRedo };
        onHistoryChangeRef.current?.({ canUndo, canRedo });
      }
    }, []);

    const measureLineMetrics = useCallback(() => {
      const view = viewRef.current;
      const mount = mountRef.current;
      if (!view || !mount) return;
      const shell = mount.closest('.lj-split-editor-shell') as HTMLElement | null;
      const baseEl = shell || mount;
      const baseRect = baseEl.getBoundingClientRect();
      const baseTop = baseRect.top + (baseEl.clientTop || 0);
      const children = Array.from(view.dom.children) as HTMLElement[];
      const next: SourceLineMetric[] = children.map((row) => {
        const r = row.getBoundingClientRect();
        const cs = window.getComputedStyle(row);
        const pt = parseFloat(cs.paddingTop) || 0;
        const lh = parseFloat(cs.lineHeight);
        const lineH = Number.isFinite(lh) && lh > 0 ? lh : Math.min(28, Math.max(18, r.height));
        return {
          top: r.top - baseTop,
          height: Math.max(18, r.height),
          labelOffsetTop: pt + lineH / 2,
        };
      });

      const prev = lastMetricsRef.current;
      if (
        prev.length === next.length &&
        prev.every(
          (m, idx) =>
            Math.abs(m.top - next[idx].top) <= 0.4 &&
            Math.abs(m.height - next[idx].height) <= 0.4 &&
            Math.abs(m.labelOffsetTop - next[idx].labelOffsetTop) <= 0.4
        )
      ) {
        return;
      }
      lastMetricsRef.current = next;
      onLineMetricsChangeRef.current?.(next);
    }, []);

    const createEditorState = useCallback((initialContent: string) => {
      const decoPlugin = new Plugin<{ activeLine: number; decos: DecorationSet }>({
        key: DECO_PLUGIN_KEY,
        state: {
          init: (_config, state) => {
            const activeLine = getActiveLineIndex(state);
            return {
              activeLine,
              decos: buildSourceDecorations(state.doc, activeLine, placeholderRef.current),
            };
          },
          apply: (tr, pluginState, _oldState, newState) => {
            const activeLine = getActiveLineIndex(newState);
            if (!tr.docChanged && activeLine === pluginState.activeLine) {
              return pluginState;
            }
            return {
              activeLine,
              decos: buildSourceDecorations(newState.doc, activeLine, placeholderRef.current),
            };
          },
        },
        props: {
          decorations: (state) => DECO_PLUGIN_KEY.getState(state)?.decos ?? DecorationSet.empty,
        },
      });

      const customKeymap = keymap({
        'Mod-z': undo,
        'Mod-Shift-z': redo,
        ...(!isMacRef.current ? { 'Ctrl-y': redo } : {}),
        Enter: (state, dispatch) => {
          if (!state.selection.empty) {
            return splitBlock(state, dispatch);
          }
          const lines = getDocLines(state.doc);
          const content = lines.join('\n');
          const pos = pmPosToRawOffset(lines, state.selection.from);
          const lineIdx = getActiveLineIndex(state);
          const analysis = analyzeMarkdownSource(lines);
          const inCodeFence = Boolean(analysis[lineIdx]?.inCodeFence);
          const edit = computeEnterContinuation(content, pos, inCodeFence);
          if (!edit) {
            return splitBlock(state, dispatch);
          }
          if (dispatch) {
            const tr = createMinimalReplaceTransaction(state, edit.content, edit.start, edit.end);
            dispatch(tr.scrollIntoView());
          }
          return true;
        },
        'Shift-Enter': splitBlock,
        Tab: (state, dispatch) => {
          const lines = getDocLines(state.doc);
          const content = lines.join('\n');
          const start = pmPosToRawOffset(lines, state.selection.from);
          const end = pmPosToRawOffset(lines, state.selection.to);
          const edit = computeTabIndent(content, start, end, false);
          if (dispatch) {
            const tr = createMinimalReplaceTransaction(state, edit.content, edit.start, edit.end);
            dispatch(tr.scrollIntoView());
          }
          return true;
        },
        'Shift-Tab': (state, dispatch) => {
          const lines = getDocLines(state.doc);
          const content = lines.join('\n');
          const start = pmPosToRawOffset(lines, state.selection.from);
          const end = pmPosToRawOffset(lines, state.selection.to);
          const edit = computeTabIndent(content, start, end, true);
          if (dispatch) {
            const tr = createMinimalReplaceTransaction(state, edit.content, edit.start, edit.end);
            dispatch(tr.scrollIntoView());
          }
          return true;
        },
      });

      return EditorState.create({
        doc: createDocFromMarkdown(initialContent),
        schema: sourceSchema,
        plugins: [
          history({ depth: 200, newGroupDelay: 400 }),
          customKeymap,
          keymap(baseKeymap),
          decoPlugin,
        ],
      });
    }, []);

    // Mount ProseMirror EditorView once
    useEffect(() => {
      const mount = mountRef.current;
      if (!mount) return;

      const view = new EditorView(mount, {
        state: createEditorState(value),
        attributes: {
          class: `lj-md-source-editor ${isFullscreen ? 'lj-md-source-editor-fullscreen' : ''}`,
          spellcheck: 'false',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Markdown 源码编辑器',
        },
        clipboardTextSerializer: (slice) => {
          const parts: string[] = [];
          slice.content.forEach((node) => {
            parts.push(node.textContent);
          });
          return parts.join('\n');
        },
        dispatchTransaction: (tr) => {
          const prevDoc = view.state.doc;
          const nextState = view.state.apply(tr);
          view.updateState(nextState);

          const isExternal = Boolean(tr.getMeta(EXTERNAL_SYNC_META));
          if (tr.docChanged && !isExternal && nextState.doc !== prevDoc) {
            onChangeRef.current(docToMarkdown(nextState.doc));
          }
          if (tr.docChanged || tr.selectionSet) {
            onSelectionChangeRef.current?.(getSelectionInfo(nextState));
          }
          emitHistoryState(nextState);
          if (tr.docChanged) {
            requestAnimationFrame(() => measureLineMetrics());
          }
        },
        handlePaste: (v, event) => {
          const items = event.clipboardData?.items;
          if (items) {
            for (const item of items) {
              if (item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                  event.preventDefault();
                  onPasteImageRef.current?.(file);
                  return true;
                }
              }
            }
          }
          const plain = event.clipboardData?.getData('text/plain');
          if (plain !== undefined && plain !== null && plain.length > 0) {
            event.preventDefault();
            const normalized = plain.replace(/\r\n|\r/g, '\n');
            if (normalized.includes('\n')) {
              const slice = new Slice(createLinesFragment(normalized), 1, 1);
              v.dispatch(v.state.tr.replaceSelection(slice).scrollIntoView());
            } else {
              v.dispatch(v.state.tr.insertText(normalized).scrollIntoView());
            }
            return true;
          }
          return false;
        },
        handleDrop: (_v, event) => {
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return false;
          const img = Array.from(files).find((f) => f.type.startsWith('image/'));
          if (img) {
            event.preventDefault();
            onPasteImageRef.current?.(img);
            return true;
          }
          return false;
        },
        handleKeyDown: (v, event) => {
          const action = matchMarkdownShortcut(event);
          if (action && onShortcutActionRef.current) {
            event.preventDefault();
            event.stopPropagation();
            onShortcutActionRef.current(action);
            return true;
          }

          // Smart selection wrapping when typing delimiter characters over non-empty selection
          if (
            !event.metaKey &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.isComposing &&
            !v.state.selection.empty
          ) {
            const pair = WRAP_PAIRS[event.key];
            if (pair) {
              event.preventDefault();
              const lines = getDocLines(v.state.doc);
              const content = lines.join('\n');
              const start = pmPosToRawOffset(lines, v.state.selection.from);
              const end = pmPosToRawOffset(lines, v.state.selection.to);
              const selected = content.slice(start, end);
              const nextContent =
                content.slice(0, start) + pair[0] + selected + pair[1] + content.slice(end);
              const tr = createMinimalReplaceTransaction(
                v.state,
                nextContent,
                start + pair[0].length,
                end + pair[0].length
              );
              v.dispatch(tr);
              return true;
            }
          }

          return false;
        },
        handleClick: (v, pos, event) => {
          const mod = isMacRef.current ? event.metaKey : event.ctrlKey;
          if (!mod || !onOpenLinkRef.current) return false;
          const lines = getDocLines(v.state.doc);
          const rawOffset = pmPosToRawOffset(lines, pos);
          const before = lines.join('\n').slice(0, rawOffset).split('\n');
          const lineIdx = Math.min(lines.length - 1, Math.max(0, before.length - 1));
          const col = before[before.length - 1]?.length ?? 0;
          const match = findLinkAtOffset(lines[lineIdx], col);
          if (!match) return false;
          event.preventDefault();
          onOpenLinkRef.current(match);
          return true;
        },
      });

      viewRef.current = view;
      emitHistoryState(view.state);
      onSelectionChangeRef.current?.(getSelectionInfo(view.state));
      requestAnimationFrame(() => measureLineMetrics());

      return () => {
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Keep fullscreen class in sync on EditorView DOM
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dom.classList.toggle('lj-md-source-editor-fullscreen', isFullscreen);
    }, [isFullscreen]);

    // Reset state (including undo stack) when switching tabs
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (prevTabIdRef.current !== tabId) {
        prevTabIdRef.current = tabId;
        const fresh = createEditorState(value);
        view.updateState(fresh);
        lastHistoryRef.current = { canUndo: false, canRedo: false };
        onHistoryChangeRef.current?.({ canUndo: false, canRedo: false });
        onSelectionChangeRef.current?.(getSelectionInfo(fresh));
        lastMetricsRef.current = [];
        requestAnimationFrame(() => measureLineMetrics());
      }
    }, [tabId, value, createEditorState, measureLineMetrics]);

    // Sync external value updates (e.g., disk reload, wiki-link insert, mode switch)
    useEffect(() => {
      const view = viewRef.current;
      if (!view || view.composing) return;
      if (prevTabIdRef.current !== tabId) return;
      const currentMd = docToMarkdown(view.state.doc);
      if (value === currentMd) return;

      const sel = getSelectionInfo(view.state);
      const tr = createMinimalReplaceTransaction(
        view.state,
        value,
        Math.min(sel.start, value.length),
        Math.min(sel.end, value.length)
      ).setMeta(EXTERNAL_SYNC_META, true);
      view.dispatch(tr);
      requestAnimationFrame(() => measureLineMetrics());
    }, [value, tabId, measureLineMetrics]);

    // Re-measure line metrics when zoom or fullscreen changes
    useLayoutEffect(() => {
      measureLineMetrics();
    }, [editorZoom, isFullscreen, measureLineMetrics]);

    // Observe container/editor resize (wrapping changes on sidebar drag or split collapse)
    useEffect(() => {
      const view = viewRef.current;
      if (!view || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => measureLineMetrics());
      ro.observe(view.dom);
      return () => ro.disconnect();
    }, [measureLineMetrics]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          viewRef.current?.focus();
        },
        undo: () => {
          const view = viewRef.current;
          if (!view) return;
          undo(view.state, view.dispatch);
          view.focus();
        },
        redo: () => {
          const view = viewRef.current;
          if (!view) return;
          redo(view.state, view.dispatch);
          view.focus();
        },
        getSelectionOffsets: () => {
          const view = viewRef.current;
          if (!view) return { start: 0, end: 0 };
          const info = getSelectionInfo(view.state);
          return { start: info.start, end: info.end };
        },
        setSelectionOffsets: (start: number, end: number, scrollIntoView = false) => {
          const view = viewRef.current;
          if (!view) return;
          const lines = getDocLines(view.state.doc);
          const maxPos = Math.max(1, view.state.doc.content.size - 1);
          const anchorPm = Math.max(1, Math.min(maxPos, rawOffsetToPmPos(lines, start)));
          const headPm = Math.max(1, Math.min(maxPos, rawOffsetToPmPos(lines, end)));
          let tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, anchorPm, headPm));
          if (scrollIntoView) tr = tr.scrollIntoView();
          view.dispatch(tr);
          view.focus();
        },
        replaceContent: (nextContent: string, nextStart: number, nextEnd: number) => {
          const view = viewRef.current;
          if (!view) return;
          const tr = createMinimalReplaceTransaction(view.state, nextContent, nextStart, nextEnd);
          view.dispatch(tr.scrollIntoView());
          view.focus();
        },
        scrollToLine: (lineIndex: number, flash = false) => {
          const view = viewRef.current;
          if (!view) return;
          const clamped = Math.max(0, Math.min(view.dom.childElementCount - 1, lineIndex));
          const row = view.dom.children[clamped] as HTMLElement | undefined;
          if (!row) return;
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
          if (flash) {
            row.classList.remove('lj-src-line-flash');
            // Force reflow to restart flash animation if clicking same line twice
            void row.offsetWidth;
            row.classList.add('lj-src-line-flash');
            setTimeout(() => row.classList.remove('lj-src-line-flash'), 1200);
          }
        },
      }),
      []
    );

    return <div ref={mountRef} className="lj-md-source-mount" />;
  }
);

MarkdownSourceEditor.displayName = 'MarkdownSourceEditor';
