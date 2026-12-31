import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditorContent, Extension, useEditor } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Image from '@tiptap/extension-image';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import {
  AlertCircle,
  AlertTriangle,
  Bold,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  Code,
  Columns2,
  Download,
  Eye,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Hash,
  Highlighter,
  ImagePlus,
  Info,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  ListTree,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  PaintRoller,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Quote,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Strikethrough,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AgentEditReviewState, BacklinkItem, EditorViewMode, LocalDoc, LocalFolder } from '../../../shared/types.js';
import {
  buildOutlineTree,
  detectActiveFoldLevel,
  getCollapsedKeysForMaxLevel,
  type OutlineHeadingItem,
  type OutlineTreeNode,
} from '../utils/outlineTree.js';
import {
  countMarkdownStats,
  createTurndown,
  extractForwardLinks,
  extractMarkdownHeadings,
  htmlToMarkdown,
  markdownToHtml,
  toLocalAssetUrl,
} from '../utils/markdown.js';
import { formatDateTime, formatFileSize } from '../utils/datetime.js';
import {
  DEFAULT_EDITOR_ZOOM,
  MAX_EDITOR_ZOOM,
  MIN_EDITOR_ZOOM,
  getZoomOptions,
  stepZoom,
} from '../utils/zoom.js';
import { formatShortcut } from '../utils/shortcuts.js';
import {
  describeFormatPainterSnapshot,
  hasAnyPaintableFormat,
  hasBlockFormat,
  hasInlineFormat,
  type ActiveMarkdownFormats,
  type CaptureFormatResult,
  type CursorPosition,
  type FormatPainterListType,
  type FormatPainterSnapshot,
  type HeadingLevelValue,
  type MarkdownLinkTarget,
} from '../utils/markdownSourceTools.js';
import { type ActiveTableState, type TableActionId } from '../utils/markdownTableTools.js';
import {
  appendColAtTableRight,
  appendRowAtTableBottom,
  focusCellFromDomElement,
  getWysiwygTableState,
  runWysiwygTableAction,
  serializeTableElementToMarkdown,
} from '../utils/tiptapTableActions.js';
import { FloatingTooltip } from './FloatingTooltip.js';
import {
  EMPTY_ACTIVE_FORMATS,
  EMPTY_TABLE_STATE,
  INITIAL_CURSOR_POSITION,
  LiveMarkdownSourceEditor,
  type LiveMarkdownHistoryState,
  type LiveMarkdownSourceEditorHandle,
} from './LiveMarkdownSourceEditor.js';
import {
  TableContextMenu,
  TableContextualToolbar,
  TableEdgeQuickHandles,
  TableGridPickerPopover,
} from './MarkdownTableControls.js';
import { ResizeHandle } from './ResizeHandle.js';
import {
  OutlineCollapseIcon,
  OutlineExpandIcon,
  PanelToggleIconButton,
} from './PanelToggleIconButton.js';

export interface ActiveEditorDoc {
  tabId: string;
  filePath: string | null;
  title: string;
  content: string;
  isDirty: boolean;
  mtimeMs: number;
  size: number;
  externallyModified: boolean;
}

export interface MarkdownEditorSelectionSnapshot {
  from: number;
  to: number;
  selectedText: string;
  hasSelection: boolean;
  cursorLine?: number;
  contextBefore: string;
  contextAfter: string;
}

export interface MarkdownEditorAgentEditResult {
  ok: boolean;
  error?: string;
  oldText?: string;
  newText?: string;
  prevContent?: string;
  prevSelectionFrom?: number;
  prevSelectionTo?: number;
  range?: { from: number; to: number };
}

export interface MarkdownEditorHandle {
  undo: () => void;
  redo: () => void;
  jumpToLine: (lineNumber: number) => void;
  jumpToHeadingIndex: (headingIndex: number) => void;
  getSelectionSnapshot: () => MarkdownEditorSelectionSnapshot | null;
  applyAgentEdit: (opts: {
    action: 'replace_selection' | 'insert_at_cursor';
    markdown: string;
    position?: 'cursor' | 'end';
    expectedSelection?: string;
  }) => MarkdownEditorAgentEditResult;
  clearAgentHighlight: () => void;
  revertAgentEdit: (review: AgentEditReviewState) => void;
}

const agentHighlightPluginKey = new PluginKey<DecorationSet>('crystalAgentHighlight');

const AgentHighlightExtension = Extension.create({
  name: 'crystalAgentHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: agentHighlightPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, prev) {
            const meta = tr.getMeta(agentHighlightPluginKey) as
              | { clear: true }
              | { from: number; to: number }
              | undefined;
            if (meta && 'clear' in meta && meta.clear) {
              return DecorationSet.empty;
            }
            if (meta && 'from' in meta && 'to' in meta) {
              const size = tr.doc.content.size;
              const from = Math.max(0, Math.min(size, meta.from));
              const to = Math.max(from, Math.min(size, meta.to));
              if (to > from) {
                return DecorationSet.create(tr.doc, [
                  Decoration.inline(from, to, { class: 'lj-agent-diff-highlight' }),
                ]);
              }
              return DecorationSet.empty;
            }
            return prev.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations(state) {
            return agentHighlightPluginKey.getState(state) || DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

function collectWysiwygBlocks(root: HTMLElement): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  const walk = (container: HTMLElement) => {
    for (const child of Array.from(container.children)) {
      if (!(child instanceof HTMLElement)) continue;
      const tag = child.tagName;
      if (tag === 'UL' || tag === 'OL') {
        for (const li of Array.from(child.children)) {
          if (!(li instanceof HTMLElement) || li.tagName !== 'LI') continue;
          blocks.push(li);
          for (const nested of Array.from(li.children)) {
            if (nested instanceof HTMLElement && (nested.tagName === 'UL' || nested.tagName === 'OL')) {
              walk(nested);
            }
          }
        }
      } else if (tag === 'BLOCKQUOTE') {
        if (child.children.length > 0) {
          walk(child);
        } else {
          blocks.push(child);
        }
      } else if (/^(H[1-6]|P|PRE|HR|TABLE|DIV)$/.test(tag)) {
        blocks.push(child);
      }
    }
  };
  walk(root);
  return blocks;
}

interface MarkdownEditorProps {
  doc: ActiveEditorDoc;
  isMac: boolean;
  mode: EditorViewMode;
  onModeChange: (mode: EditorViewMode) => void;
  editorZoom: number;
  onSetZoom: (nextPercent: number) => void;
  onAdjustZoomByWheel: (deltaY: number, deltaMode: number) => void;
  workspaceRoot: string | null;
  workspaceFolders: LocalFolder[];
  workspaceDocs: LocalDoc[];
  backlinks: BacklinkItem[];
  outlineOpen: boolean;
  outlineWidth: number;
  onResizeOutline: (deltaX: number) => void;
  inspectorWidth: number;
  onResizeInspector: (deltaX: number) => void;
  resizingPanel: boolean;
  onResizeStateChange: (resizing: boolean) => void;
  outlineEnterFromDock?: boolean;
  hideCollapsedOutlineRail?: boolean;
  outlineCollapsingToDock?: boolean;
  onToggleOutline: () => void;
  onCollapseAllLeftPanels?: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  showLineNumbers: boolean;
  onToggleLineNumbers: () => void;
  autoSaveEnabled: boolean;
  saving: boolean;
  saveStatusText: string | null;
  onContentChange: (nextMd: string) => void;
  onSave: () => Promise<void>;
  onSaveAs: () => Promise<void>;
  onRenameFile: (oldPath: string, nextTitle: string) => Promise<void>;
  onTrashFile: (filePath: string, title: string) => void;
  onSelectWikiLink: (target: string) => void;
  onReloadFromDisk: () => Promise<void>;
  onKeepLocalOverDisk: () => void;
  onExportHtml: () => Promise<void>;
  onExportPdf: () => Promise<void>;
  onRevealInFolder: (filePath: string) => void;
  onOpenContainingWorkspace: (filePath: string) => void;
}

const CrystalImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      'data-md-src': {
        default: null,
        parseHTML: (element) => element.getAttribute('data-md-src'),
        renderHTML: (attributes) => {
          if (!attributes['data-md-src']) return {};
          return { 'data-md-src': attributes['data-md-src'] as string };
        },
      },
    };
  },
});

const CrystalLink = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      'data-wiki-target': {
        default: null,
        parseHTML: (element) => element.getAttribute('data-wiki-target'),
        renderHTML: (attributes) => {
          if (!attributes['data-wiki-target']) return {};
          return { 'data-wiki-target': attributes['data-wiki-target'] as string };
        },
      },
    };
  },
});

const CrystalHighlight = Highlight.extend({
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-h': () => this.editor.commands.toggleHighlight(),
    };
  },
});

const CrystalTaskList = TaskList.extend({
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-9': () => this.editor.commands.toggleTaskList(),
    };
  },
});

const CrystalTable = Table.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      'Mod-Alt-t': () => this.editor.commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
      'Mod-Enter': () => {
        if (!this.editor.isActive('table')) return false;
        return runWysiwygTableAction(this.editor, 'addRowAfter').ok;
      },
    };
  },
});

const tableAlignAttributeConfig = {
  default: null as string | null,
  parseHTML: (element: HTMLElement) => {
    const raw =
      element.getAttribute('data-align') ||
      element.getAttribute('align') ||
      element.style?.textAlign ||
      '';
    const normalized = raw.trim().toLowerCase();
    return normalized === 'center' || normalized === 'right' || normalized === 'left' ? normalized : null;
  },
  renderHTML: (attributes: { textAlign?: string | null }) => {
    const align = attributes.textAlign;
    if (!align || (align !== 'left' && align !== 'center' && align !== 'right')) return {};
    return {
      'data-align': align,
      style: `text-align: ${align}`,
    };
  },
};

const CrystalTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: tableAlignAttributeConfig,
    };
  },
});

const CrystalTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: tableAlignAttributeConfig,
    };
  },
});

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(({
  doc,
  isMac,
  mode,
  onModeChange,
  editorZoom,
  onSetZoom,
  onAdjustZoomByWheel,
  workspaceRoot,
  workspaceFolders,
  workspaceDocs,
  backlinks,
  outlineOpen,
  outlineWidth,
  onResizeOutline,
  inspectorWidth,
  onResizeInspector,
  resizingPanel,
  onResizeStateChange,
  outlineEnterFromDock = false,
  hideCollapsedOutlineRail = false,
  outlineCollapsingToDock = false,
  onToggleOutline,
  onCollapseAllLeftPanels,
  inspectorOpen,
  onToggleInspector,
  isFullscreen,
  onToggleFullscreen,
  showLineNumbers,
  onToggleLineNumbers,
  autoSaveEnabled,
  saving,
  saveStatusText,
  onContentChange,
  onSave,
  onSaveAs,
  onRenameFile,
  onTrashFile,
  onSelectWikiLink,
  onReloadFromDisk,
  onKeepLocalOverDisk,
  onExportHtml,
  onExportPdf,
  onRevealInFolder,
  onOpenContainingWorkspace,
}, ref) => {
  const [titleInput, setTitleInput] = useState(doc.title);
  const [titleEditing, setTitleEditing] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const titleBeforeEditRef = useRef(doc.title);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [headingMenuOpen, setHeadingMenuOpen] = useState(false);
  const [docLinkMenuOpen, setDocLinkMenuOpen] = useState(false);
  const viewMenuWrapRef = useRef<HTMLDivElement>(null);
  const headingMenuWrapRef = useRef<HTMLDivElement>(null);
  const docLinkMenuWrapRef = useRef<HTMLDivElement>(null);
  const [previewCollapsed, setPreviewCollapsed] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageTip, setImageTip] = useState<{ text: string; tone: 'success' | 'info' | 'warning' } | null>(null);
  const imageTipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  // Silent bottom-right save confirmation toast (supports native popover="manual" top-layer)
  type SaveToastTone = 'saving' | 'success' | 'warning' | 'error';
  interface SaveToastState {
    id: number;
    tone: SaveToastTone;
    title: string;
    detail?: string;
  }
  const [saveToast, setSaveToast] = useState<SaveToastState | null>(null);
  const [srSaveAnnouncement, setSrSaveAnnouncement] = useState('');
  const saveToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveToastSeqRef = useRef(0);
  const saveToastPinnedRef = useRef(false);
  const saveToastElRef = useRef<HTMLDivElement | null>(null);
  const prevSavingRef = useRef(saving);
  const prevSaveStatusTextRef = useRef<string | null>(saveStatusText);

  const supportsNativePopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

  const clearSaveToastTimer = useCallback(() => {
    if (saveToastTimerRef.current) {
      clearTimeout(saveToastTimerRef.current);
      saveToastTimerRef.current = null;
    }
  }, []);

  const announceSaveStatus = useCallback((text: string) => {
    if (typeof document === 'undefined') return;
    const docWithNotify = document as Document & { ariaNotify?: (msg: string) => void };
    if (typeof docWithNotify.ariaNotify === 'function') {
      docWithNotify.ariaNotify(text);
    } else {
      setSrSaveAnnouncement('');
      queueMicrotask(() => setSrSaveAnnouncement(text));
    }
  }, []);

  const dismissSaveToast = useCallback(() => {
    clearSaveToastTimer();
    saveToastPinnedRef.current = false;
    setSaveToast(null);
  }, [clearSaveToastTimer]);

  const scheduleSaveToastDismiss = useCallback(
    (ms: number) => {
      clearSaveToastTimer();
      saveToastTimerRef.current = setTimeout(() => {
        if (saveToastPinnedRef.current) return;
        setSaveToast(null);
        saveToastTimerRef.current = null;
      }, ms);
    },
    [clearSaveToastTimer]
  );

  const showSaveToast = useCallback(
    (tone: SaveToastTone, title: string, detail?: string, durationMs?: number) => {
      if (typeof document !== 'undefined' && document.querySelector('dialog[open]')) {
        return;
      }
      const nextId = ++saveToastSeqRef.current;
      setSaveToast({ id: nextId, tone, title, detail });
      if (tone !== 'saving') {
        announceSaveStatus(detail ? `${title}，${detail}` : title);
      }
      const ttl =
        durationMs ??
        (tone === 'saving' ? 15000 : tone === 'success' ? 2400 : 4200);
      if (!saveToastPinnedRef.current) {
        scheduleSaveToastDismiss(ttl);
      }
    },
    [announceSaveStatus, scheduleSaveToastDismiss]
  );

  useEffect(() => {
    return () => {
      if (saveToastTimerRef.current) {
        clearTimeout(saveToastTimerRef.current);
        saveToastTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (saving && !prevSavingRef.current) {
      showSaveToast('saving', '正在保存 Markdown 文档…');
    }
    prevSavingRef.current = saving;
  }, [saving, showSaveToast]);

  useEffect(() => {
    if (saveStatusText && saveStatusText !== prevSaveStatusTextRef.current) {
      const timeStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      showSaveToast('success', saveStatusText, timeStr);
    }
    prevSaveStatusTextRef.current = saveStatusText;
  }, [saveStatusText, showSaveToast]);

  useLayoutEffect(() => {
    if (!supportsNativePopover) return;
    const el = saveToastElRef.current as
      | (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void })
      | null;
    if (!el) return;
    if (saveToast) {
      try {
        if (!el.matches(':popover-open')) {
          el.showPopover?.();
        }
      } catch {
        // ignore popover state errors
      }
    }
    return () => {
      try {
        if (el.isConnected && el.matches(':popover-open')) {
          el.hidePopover?.();
        }
      } catch {
        // ignore popover state errors
      }
    };
  }, [saveToast, supportsNativePopover]);

  useEffect(() => {
    setTitleEditing(false);
    setTitleInput(doc.title);
  }, [doc.tabId, doc.title]);

  useEffect(() => {
    setViewMenuOpen(false);
    setHeadingMenuOpen(false);
    setDocLinkMenuOpen(false);
  }, [doc.tabId]);

  useEffect(() => {
    if (!titleEditing) return;
    const input = titleInputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [titleEditing]);

  useEffect(() => {
    if (!viewMenuOpen && !headingMenuOpen && !docLinkMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (viewMenuOpen && viewMenuWrapRef.current && !viewMenuWrapRef.current.contains(target)) {
        setViewMenuOpen(false);
      }
      if (headingMenuOpen && headingMenuWrapRef.current && !headingMenuWrapRef.current.contains(target)) {
        setHeadingMenuOpen(false);
      }
      if (docLinkMenuOpen && docLinkMenuWrapRef.current && !docLinkMenuWrapRef.current.contains(target)) {
        setDocLinkMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (viewMenuOpen) {
          setViewMenuOpen(false);
          viewMenuWrapRef.current?.querySelector<HTMLButtonElement>('[data-wiki-view-trigger]')?.focus();
        }
        if (headingMenuOpen) {
          setHeadingMenuOpen(false);
        }
        if (docLinkMenuOpen) {
          setDocLinkMenuOpen(false);
        }
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [viewMenuOpen, headingMenuOpen, docLinkMenuOpen]);

  const [formatPainter, setFormatPainter] = useState<{
    snapshot: FormatPainterSnapshot;
    mode: 'single' | 'locked';
    summary: string;
  } | null>(null);
  const formatPainterRef = useRef(formatPainter);
  formatPainterRef.current = formatPainter;
  const formatPainterActivatedAtRef = useRef(0);

  const showImageTip = useCallback(
    (text: string, tone: 'success' | 'info' | 'warning' = 'success', durationMs = 3500) => {
      if (imageTipTimerRef.current) {
        clearTimeout(imageTipTimerRef.current);
        imageTipTimerRef.current = null;
      }
      setImageTip({ text, tone });
      if (durationMs > 0) {
        imageTipTimerRef.current = setTimeout(() => {
          imageTipTimerRef.current = null;
          setImageTip(null);
        }, durationMs);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (imageTipTimerRef.current) clearTimeout(imageTipTimerRef.current);
    };
  }, []);

  const [wysiwygHeadings, setWysiwygHeadings] = useState<OutlineHeadingItem[]>([]);
  const [collapsedOutlineKeys, setCollapsedOutlineKeys] = useState<Set<string>>(() => new Set());
  const [activeOutlineIndex, setActiveOutlineIndex] = useState<number | null>(null);
  const [toolbarTick, setToolbarTick] = useState(0);

  const editorScrollRef = useRef<HTMLDivElement>(null);
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const wysiwygGutterRef = useRef<HTMLDivElement>(null);
  const liveSourceRef = useRef<LiveMarkdownSourceEditorHandle>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const exportWrapRef = useRef<HTMLDivElement>(null);
  const onAdjustZoomByWheelRef = useRef(onAdjustZoomByWheel);
  onAdjustZoomByWheelRef.current = onAdjustZoomByWheel;

  const [splitFormats, setSplitFormats] = useState<ActiveMarkdownFormats>(EMPTY_ACTIVE_FORMATS);
  const [splitCursor, setSplitCursor] = useState<CursorPosition>(INITIAL_CURSOR_POSITION);
  const [splitHistoryState, setSplitHistoryState] = useState<LiveMarkdownHistoryState>({
    canUndo: false,
    canRedo: false,
  });
  const [splitTableState, setSplitTableState] = useState<ActiveTableState>(EMPTY_TABLE_STATE);
  const [tableContextMenu, setTableContextMenu] = useState<{
    x: number;
    y: number;
    tableEl?: HTMLTableElement | null;
  } | null>(null);
  const [hoveredTableEl, setHoveredTableEl] = useState<HTMLTableElement | null>(null);
  const tableHandleHoveringRef = useRef(false);
  const tableHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef = useRef<EditorViewMode>(mode);
  modeRef.current = mode;
  const wysiwygBlocksRef = useRef<HTMLElement[]>([]);
  const [wysiwygMarkers, setWysiwygMarkers] = useState<Array<{ line: number; top: number; height: number }>>([]);
  const [activeWysiwygLine, setActiveWysiwygLine] = useState<number | null>(null);

  useEffect(() => {
    const el = editorScrollRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      onAdjustZoomByWheelRef.current(e.deltaY, e.deltaMode);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const zoomOptions = useMemo(() => getZoomOptions(editorZoom), [editorZoom]);

  const zoomControls = (
    <div data-wiki-zoom-controls="true" className="pointer-events-auto flex shrink-0 items-center gap-0.5 text-[11px]">
      <FloatingTooltip label="缩小视图" shortcut={formatShortcut(isMac, 'Mod+-')} placement="top">
        <button
          type="button"
          disabled={editorZoom <= MIN_EDITOR_ZOOM}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSetZoom(stepZoom(editorZoom, 'out'))}
          aria-label="缩小视图"
          className="rounded-md p-1 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-35 disabled:hover:bg-transparent dark:hover:bg-white/10"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
      </FloatingTooltip>
      <FloatingTooltip label="编辑器缩放比例（支持 Ctrl/Cmd+滚轮 或双指捏合）" placement="top">
        <select
          aria-label="编辑器缩放比例"
          value={editorZoom}
          onChange={(e) => onSetZoom(Number(e.target.value))}
          className="w-[3.5rem] shrink-0 cursor-pointer rounded-md bg-transparent px-1 py-0.5 text-center font-mono text-[11px] font-medium tabular-nums text-gray-500 hover:bg-gray-100 focus:outline-none dark:hover:bg-white/10"
        >
          {zoomOptions.map((pct) => (
            <option key={pct} value={pct}>
              {pct}%
            </option>
          ))}
        </select>
      </FloatingTooltip>
      <FloatingTooltip label="放大视图" shortcut={formatShortcut(isMac, 'Mod+=')} placement="top">
        <button
          type="button"
          disabled={editorZoom >= MAX_EDITOR_ZOOM}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSetZoom(stepZoom(editorZoom, 'in'))}
          aria-label="放大视图"
          className="rounded-md p-1 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-35 disabled:hover:bg-transparent dark:hover:bg-white/10"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
      </FloatingTooltip>
      <FloatingTooltip
        label={editorZoom === DEFAULT_EDITOR_ZOOM ? '当前已是默认 100%' : '重置为 100%'}
        shortcut={formatShortcut(isMac, 'Mod+0')}
        placement="top"
      >
        <button
          type="button"
          disabled={editorZoom === DEFAULT_EDITOR_ZOOM}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSetZoom(DEFAULT_EDITOR_ZOOM)}
          aria-label="重置缩放为 100%"
          className="rounded-md p-1 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-white/10"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </FloatingTooltip>
    </div>
  );

  const saveShortcutLabel = formatShortcut(isMac, 'Mod+S');

  const toolbarSaveButton = (
    <FloatingTooltip
      label={doc.isDirty ? '保存 Markdown 文档（有未保存修改）' : doc.filePath ? '保存 Markdown 文档' : '保存文件'}
      shortcut={saveShortcutLabel}
      placement="bottom"
    >
      <button
        type="button"
        data-wiki-save-button="true"
        aria-label={doc.filePath ? '保存 Markdown 文档' : '保存文件'}
        aria-disabled={saving}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (saving) return;
          void (doc.filePath ? onSave() : onSaveAs());
        }}
        className={`relative inline-flex items-center justify-center rounded p-1.5 transition ${
          doc.isDirty
            ? 'text-blue-600 hover:bg-gray-100 hover:text-blue-700 dark:hover:bg-white/10'
            : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10'
        } ${saving ? 'opacity-60' : ''}`}
      >
        <Save className="h-3.5 w-3.5" aria-hidden="true" />
        {doc.isDirty && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-500 ring-1 ring-white dark:ring-zinc-900"
          />
        )}
      </button>
    </FloatingTooltip>
  );

  const suppressingEmitRef = useRef(false);
  const hydratedKeyRef = useRef<string | null>(null);
  const lastModeRef = useRef<EditorViewMode>(mode);
  const latestContentRef = useRef(doc.content);
  latestContentRef.current = doc.content;

  useEffect(() => {
    setTitleInput(doc.title);
  }, [doc.tabId, doc.title]);

  useEffect(() => {
    setCollapsedOutlineKeys(new Set());
    setActiveOutlineIndex(null);
    hydratedKeyRef.current = null;
    setSplitFormats(EMPTY_ACTIVE_FORMATS);
    setSplitCursor(INITIAL_CURSOR_POSITION);
    setSplitHistoryState({ canUndo: false, canRedo: false });
    setSplitTableState(EMPTY_TABLE_STATE);
    setTableContextMenu(null);
    setHoveredTableEl(null);
  }, [doc.tabId]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (exportWrapRef.current && !exportWrapRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [exportMenuOpen]);

  const docPathRef = useRef(doc.filePath);
  docPathRef.current = doc.filePath;
  const onContentChangeRef = useRef(onContentChange);
  onContentChangeRef.current = onContentChange;
  const onSelectWikiLinkRef = useRef(onSelectWikiLink);
  onSelectWikiLinkRef.current = onSelectWikiLink;
  const uploadImageRef = useRef<(file: File) => Promise<void>>(async () => {});

  const CrystalCustomShortcuts = useMemo(
    () =>
      Extension.create({
        name: 'crystalCustomShortcuts',
        addKeyboardShortcuts() {
          return {
            'Mod-Alt-0': () => this.editor.commands.setParagraph(),
            'Mod-Alt-h': () => this.editor.commands.setHorizontalRule(),
            'Mod-Alt-i': () => {
              imageInputRef.current?.click();
              return true;
            },
          };
        },
      }),
    []
  );

  const editor = useEditor(
    {
      extensions: [
        StarterKit,
        Placeholder.configure({
          placeholder: '开始书写 Markdown / 富文本内容，支持直接粘贴截图保存至 ./assets/ 与 [[双链]]...',
        }),
        CrystalImage.configure({ inline: false, allowBase64: true }),
        CrystalHighlight.configure({ multicolor: false }),
        CrystalLink.configure({ openOnClick: false, autolink: true }),
        CrystalTaskList,
        TaskItem.configure({ nested: true }),
        CrystalTable.configure({ resizable: false }),
        TableRow,
        CrystalTableHeader,
        CrystalTableCell,
        CrystalCustomShortcuts,
        AgentHighlightExtension,
      ],
      editorProps: {
        handleClick: (_view, _pos, event) => {
          if (formatPainterRef.current) return false;
          const target = event.target as HTMLElement | null;
          const linkEl = target?.closest('a') as HTMLAnchorElement | null;
          if (!linkEl) return false;
          const wikiTarget = linkEl.getAttribute('data-wiki-target');
          const href = linkEl.getAttribute('href') || '';
          if (wikiTarget || href.startsWith('#crystal-wiki-')) {
            event.preventDefault();
            onSelectWikiLinkRef.current(wikiTarget || href.replace(/^#crystal-wiki-/, ''));
            return true;
          }
          if (/^(https?:|mailto:)/i.test(href)) {
            event.preventDefault();
            void window.crystalAPI.openExternal(href);
            return true;
          }
          if (href && !href.startsWith('#')) {
            event.preventDefault();
            onSelectWikiLinkRef.current(href);
            return true;
          }
          return false;
        },
        handlePaste: (_view, event) => {
          const items = event.clipboardData?.items;
          if (!items) return false;
          for (const item of items) {
            if (item.type.startsWith('image/')) {
              const file = item.getAsFile();
              if (file) {
                event.preventDefault();
                void uploadImageRef.current(file);
                return true;
              }
            }
          }
          return false;
        },
        handleDrop: (_view, event) => {
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return false;
          const imgFile = Array.from(files).find((f) => f.type.startsWith('image/'));
          if (imgFile) {
            event.preventDefault();
            void uploadImageRef.current(imgFile);
            return true;
          }
          return false;
        },
      },
    },
    [doc.tabId]
  );

  const editorRef = useRef(editor);
  editorRef.current = editor;

  function extractEditorHeadings(ed: NonNullable<typeof editor>): OutlineHeadingItem[] {
    const items: OutlineHeadingItem[] = [];
    ed.state.doc.descendants((node) => {
      if (node.type.name === 'heading') {
        const text = node.textContent.trim();
        if (text) {
          items.push({
            index: items.length,
            level: Number(node.attrs.level || 1),
            text,
          });
        }
      }
    });
    return items;
  }

  // Hydrate Tiptap when opening a tab or reloading from disk
  useEffect(() => {
    if (!editor) return;
    const hydrateSignature = `${doc.tabId}:${doc.mtimeMs}`;
    const switchingIntoWysiwyg = lastModeRef.current !== 'wysiwyg' && mode === 'wysiwyg';
    if (hydratedKeyRef.current === hydrateSignature && !switchingIntoWysiwyg) {
      return;
    }
    lastModeRef.current = mode;

    // Avoid resetting Tiptap if it was just updated by itself
    if (hydratedKeyRef.current === hydrateSignature && !switchingIntoWysiwyg) return;

    suppressingEmitRef.current = true;
    const html = markdownToHtml(doc.content, true, doc.filePath);
    editor.commands.setContent(html, false);
    hydratedKeyRef.current = hydrateSignature;
    setWysiwygHeadings(extractEditorHeadings(editor));
    requestAnimationFrame(() => {
      suppressingEmitRef.current = false;
      if (!editor.isDestroyed) {
        setWysiwygHeadings(extractEditorHeadings(editor));
      }
    });
  }, [editor, doc.tabId, doc.mtimeMs, doc.filePath, mode]);

  // Listen to Tiptap edits and serialize cleanly back to Markdown
  useEffect(() => {
    if (!editor) return;
    const syncHeadings = () => setWysiwygHeadings(extractEditorHeadings(editor));
    const handleUpdate = () => {
      syncHeadings();
      setToolbarTick((t) => t + 1);
      if (suppressingEmitRef.current || lastModeRef.current !== 'wysiwyg') return;
      const md = htmlToMarkdown(editor.getHTML(), docPathRef.current);
      if (md !== latestContentRef.current) {
        onContentChangeRef.current(md);
      }
    };
    const handleSelection = () => setToolbarTick((t) => t + 1);

    editor.on('update', handleUpdate);
    editor.on('selectionUpdate', handleSelection);
    return () => {
      editor.off('update', handleUpdate);
      editor.off('selectionUpdate', handleSelection);
    };
  }, [editor]);

  function handleModeSwitch(nextMode: EditorViewMode) {
    if (nextMode === mode) return;
    if (mode === 'wysiwyg' && editor && !editor.isDestroyed) {
      const md = htmlToMarkdown(editor.getHTML(), doc.filePath);
      if (md !== doc.content) {
        onContentChange(md);
      }
    } else if (nextMode === 'wysiwyg' && editor && !editor.isDestroyed) {
      suppressingEmitRef.current = true;
      const html = markdownToHtml(doc.content, true, doc.filePath);
      editor.commands.setContent(html, false);
      setWysiwygHeadings(extractEditorHeadings(editor));
      requestAnimationFrame(() => {
        suppressingEmitRef.current = false;
        if (!editor.isDestroyed) setWysiwygHeadings(extractEditorHeadings(editor));
      });
    }
    lastModeRef.current = nextMode;
    onModeChange(nextMode);
  }

  async function saveAndInsertLocalImage(file: File) {
    setImageError(null);
    if (!doc.filePath) {
      setImageError('未命名笔记请先保存（Cmd/Ctrl + S）确定文件路径后，再插入本地图片到 ./assets/ 目录。');
      return;
    }
    setUploadingImage(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const saved = await window.crystalAPI.saveImageAsset(
        doc.filePath,
        file.name || 'image.png',
        file.type || 'image/png',
        buf
      );
      insertImageToken(saved.relativePath, saved.absolutePath, saved.fileName);
      showImageTip(
        saved.deduplicated
          ? `命中本地图库去重，已复用 ${saved.relativePath}`
          : `已保存图片至 ${saved.relativePath}`,
        'success',
        4000
      );
    } catch (err) {
      setImageError((err as Error).message || '图片保存失败');
    } finally {
      setUploadingImage(false);
    }
  }

  uploadImageRef.current = saveAndInsertLocalImage;

  function insertImageToken(relPath: string, absPath: string, alt: string) {
    const mdToken = `![${alt}](${relPath})`;
    if (mode === 'split') {
      if (liveSourceRef.current) {
        liveSourceRef.current.insertText(`\n${mdToken}\n`);
      } else {
        onContentChange(`${doc.content}${doc.content.endsWith('\n') || !doc.content ? '' : '\n'}\n${mdToken}\n`);
      }
    } else if (editor) {
      const displayUrl = toLocalAssetUrl(relPath, doc.filePath) || `crystal-asset://local?path=${encodeURIComponent(absPath)}`;
      editor
        .chain()
        .focus()
        .setImage({
          src: displayUrl,
          alt,
          'data-md-src': relPath,
        } as unknown as { src: string; alt?: string })
        .run();
    }
  }

  const handleUndo = useCallback(() => {
    if (mode === 'wysiwyg' && editor && !editor.isDestroyed) {
      editor.chain().focus().undo().run();
      return;
    }
    if (mode === 'split') {
      liveSourceRef.current?.undo();
    }
  }, [mode, editor]);

  const handleRedo = useCallback(() => {
    if (mode === 'wysiwyg' && editor && !editor.isDestroyed) {
      editor.chain().focus().redo().run();
      return;
    }
    if (mode === 'split') {
      liveSourceRef.current?.redo();
    }
  }, [mode, editor]);

  const canUndo =
    mode === 'wysiwyg'
      ? Boolean(editor?.can().undo())
      : mode === 'split' && splitHistoryState.canUndo;
  const canRedo =
    mode === 'wysiwyg'
      ? Boolean(editor?.can().redo())
      : mode === 'split' && splitHistoryState.canRedo;

  const handleSplitStatusChange = useCallback(
    (status: {
      formats: ActiveMarkdownFormats;
      cursor: CursorPosition;
      history: LiveMarkdownHistoryState;
      tableState: ActiveTableState;
    }) => {
      setSplitFormats(status.formats);
      setSplitCursor(status.cursor);
      setSplitHistoryState(status.history);
      setSplitTableState(status.tableState);
    },
    []
  );

  function insertWikiLink(targetTitle: string) {
    if (!targetTitle) return;
    const token = `[[${targetTitle}]]`;
    if (mode === 'split') {
      if (liveSourceRef.current) {
        liveSourceRef.current.insertText(` ${token} `);
      } else {
        onContentChange(`${doc.content} ${token}`);
      }
    } else if (mode === 'wysiwyg' && editor) {
      editor
        .chain()
        .focus()
        .insertContent([
          {
            type: 'text',
            text: targetTitle,
            marks: [
              {
                type: 'link',
                attrs: {
                  href: `#crystal-wiki-${targetTitle}`,
                  'data-wiki-target': targetTitle,
                },
              },
            ],
          },
          { type: 'text', text: ' ' },
        ])
        .run();
    } else {
      onContentChange(`${doc.content} ${token}`);
    }
  }

  const markdownHeadings = useMemo(() => extractMarkdownHeadings(doc.content), [doc.content]);
  const outlineItems = useMemo(() => {
    if (mode === 'wysiwyg' && wysiwygHeadings.length > 0) return wysiwygHeadings;
    return markdownHeadings;
  }, [mode, wysiwygHeadings, markdownHeadings]);

  const outlineTree = useMemo(() => buildOutlineTree(outlineItems), [outlineItems]);
  const activeFoldLevel = useMemo(
    () => detectActiveFoldLevel(outlineTree.collapsibleNodes, outlineTree.parentLevels, collapsedOutlineKeys),
    [outlineTree.collapsibleNodes, outlineTree.parentLevels, collapsedOutlineKeys]
  );

  function toggleOutlineNode(key: string) {
    setCollapsedOutlineKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function foldOutlineToLevel(level: number | 'all') {
    if (level === 'all') {
      setCollapsedOutlineKeys(new Set());
      return;
    }
    setCollapsedOutlineKeys(getCollapsedKeysForMaxLevel(outlineTree.allNodes, level));
  }

  function scrollPreviewContainerToHeading(container: HTMLElement | null, headingIndex: number) {
    if (!container) return;
    const headings = Array.from(container.querySelectorAll('h1, h2, h3, h4, h5, h6')).filter(
      (el) => (el.textContent || '').trim().length > 0
    );
    const target = headings[headingIndex] as HTMLElement | undefined;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('bg-blue-50', 'rounded');
      setTimeout(() => target.classList.remove('bg-blue-50', 'rounded'), 1200);
    }
  }

  function handleJumpToHeading(item: OutlineHeadingItem) {
    setActiveOutlineIndex(item.index);
    if (mode === 'wysiwyg') {
      scrollPreviewContainerToHeading(
        editorContainerRef.current?.querySelector('.ProseMirror') as HTMLElement | null,
        item.index
      );
      return;
    }
    if (mode === 'preview') {
      scrollPreviewContainerToHeading(previewContainerRef.current, item.index);
      return;
    }
    const src = liveSourceRef.current;
    if (src) {
      if (item.charOffset !== undefined) {
        src.jumpToOffset(item.charOffset);
      } else if (item.lineIndex !== undefined) {
        src.jumpToLine(item.lineIndex + 1);
      }
    }
    if (!previewCollapsed) {
      scrollPreviewContainerToHeading(previewContainerRef.current, item.index);
    }
  }

  const handleSplitNavigateLink = useCallback(
    (target: MarkdownLinkTarget) => {
      if (target.kind === 'external') {
        void window.crystalAPI.openExternal(target.target);
        return;
      }
      if (target.kind === 'anchor') {
        const needle = decodeURIComponent(target.target).trim().toLowerCase();
        const match = outlineItems.find((h) => h.text.trim().toLowerCase() === needle);
        if (match) handleJumpToHeading(match);
        return;
      }
      onSelectWikiLink(target.target);
    },
    [outlineItems, onSelectWikiLink, mode, previewCollapsed]
  );

  const wysiwygDigitCount = Math.max(2, String(Math.max(1, wysiwygMarkers.length)).length);

  const syncWysiwygGutter = useCallback(() => {
    if (!showLineNumbers || mode !== 'wysiwyg') return;
    const gutter = wysiwygGutterRef.current;
    const proseMirror = editorContainerRef.current?.querySelector('.ProseMirror') as HTMLElement | null;
    if (!gutter || !proseMirror) {
      wysiwygBlocksRef.current = [];
      setWysiwygMarkers([]);
      setActiveWysiwygLine(null);
      return;
    }
    const blocks = collectWysiwygBlocks(proseMirror);
    wysiwygBlocksRef.current = blocks;
    const gutterRect = gutter.getBoundingClientRect();
    const nextMarkers = blocks.map((el, idx) => {
      const r = el.getBoundingClientRect();
      const cs = window.getComputedStyle(el);
      const lh = parseFloat(cs.lineHeight);
      const rowH = Number.isFinite(lh) && lh > 0 ? lh : Math.min(28, Math.max(18, r.height));
      const firstLineH = Math.min(r.height, rowH);
      return {
        line: idx + 1,
        top: r.top - gutterRect.top,
        height: Math.max(18, firstLineH),
      };
    });

    setWysiwygMarkers((prev) => {
      if (
        prev.length === nextMarkers.length &&
        prev.every(
          (m, i) =>
            m.line === nextMarkers[i].line &&
            Math.abs(m.top - nextMarkers[i].top) <= 0.5 &&
            Math.abs(m.height - nextMarkers[i].height) <= 0.5
        )
      ) {
        return prev;
      }
      return nextMarkers;
    });

    if (editor && !editor.isDestroyed) {
      try {
        const domInfo = editor.view.domAtPos(editor.state.selection.from);
        let node: Node | null = domInfo.node;
        if (node.nodeType === Node.TEXT_NODE) {
          node = node.parentElement;
        }
        const idx = blocks.findIndex((b) => node && (b === node || b.contains(node)));
        setActiveWysiwygLine(idx >= 0 ? idx + 1 : null);
      } catch {
        setActiveWysiwygLine(null);
      }
    }
  }, [showLineNumbers, mode, editor]);

  useLayoutEffect(() => {
    if (!showLineNumbers || mode !== 'wysiwyg') return;
    syncWysiwygGutter();
  }, [showLineNumbers, mode, editorZoom, toolbarTick, wysiwygHeadings, syncWysiwygGutter]);

  useEffect(() => {
    if (!showLineNumbers || mode !== 'wysiwyg') return;
    const container = editorContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncWysiwygGutter());
    ro.observe(container);
    const proseMirror = container.querySelector('.ProseMirror');
    if (proseMirror) ro.observe(proseMirror);
    return () => ro.disconnect();
  }, [showLineNumbers, mode, editor, syncWysiwygGutter]);

  function handleWysiwygGutterClick(lineNum: number) {
    if (!editor || editor.isDestroyed) return;
    const blockEl = wysiwygBlocksRef.current[lineNum - 1];
    if (!blockEl) return;
    try {
      const rawPos = editor.view.posAtDOM(blockEl, 0);
      const maxPos = Math.max(1, editor.state.doc.content.size);
      const safePos = Math.min(maxPos, Math.max(1, rawPos));
      editor.chain().focus().setTextSelection(safePos).run();
    } catch {
      editor.chain().focus().run();
    }
  }

  const jumpToLine = useCallback(
    (lineNumber: number) => {
      const targetLine = Math.max(1, Math.floor(lineNumber));
      if (mode === 'split') {
        liveSourceRef.current?.jumpToLine(targetLine);
        return;
      }

      if (mode === 'wysiwyg') {
        const proseMirror = editorContainerRef.current?.querySelector('.ProseMirror') as HTMLElement | null;
        if (!proseMirror) return;
        const blocks = collectWysiwygBlocks(proseMirror);
        if (blocks.length === 0) return;
        const idx = Math.max(0, Math.min(blocks.length - 1, targetLine - 1));
        const targetEl = blocks[idx];
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetEl.classList.add('bg-blue-50', 'rounded');
        setTimeout(() => targetEl.classList.remove('bg-blue-50', 'rounded'), 1200);
        if (editor && !editor.isDestroyed) {
          try {
            const rawPos = editor.view.posAtDOM(targetEl, 0);
            const maxPos = Math.max(1, editor.state.doc.content.size);
            const safePos = Math.min(maxPos, Math.max(1, rawPos));
            editor.chain().focus().setTextSelection(safePos).run();
          } catch {
            editor.chain().focus().run();
          }
        }
        return;
      }

      const scrollEl = editorScrollRef.current;
      const previewEl = previewContainerRef.current;
      if (scrollEl && previewEl) {
        const totalLines = Math.max(1, latestContentRef.current.split('\n').length);
        const ratio = Math.min(1, Math.max(0, (targetLine - 1) / totalLines));
        const previewRect = previewEl.getBoundingClientRect();
        const scrollRect = scrollEl.getBoundingClientRect();
        const targetTop =
          scrollEl.scrollTop + (previewRect.top - scrollRect.top) + ratio * previewEl.offsetHeight - scrollEl.clientHeight * 0.3;
        scrollEl.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
      }
    },
    [mode, editor]
  );

  const jumpToHeadingIndex = useCallback(
    (headingIndex: number) => {
      const item = outlineItems[headingIndex];
      if (item) handleJumpToHeading(item);
    },
    [outlineItems, mode, previewCollapsed, doc.content]
  );

  const getSelectionSnapshot = useCallback((): MarkdownEditorSelectionSnapshot | null => {
    if (mode === 'split') {
      return liveSourceRef.current?.getSelectionSnapshot() ?? null;
    }
    if (mode === 'preview') {
      const sel = window.getSelection();
      const selectedText = sel ? sel.toString() : '';
      return {
        from: 0,
        to: selectedText.length,
        selectedText,
        hasSelection: selectedText.length > 0,
        contextBefore: '',
        contextAfter: '',
      };
    }
    if (!editor || editor.isDestroyed) return null;
    const { from, to } = editor.state.selection;
    const size = editor.state.doc.content.size;
    const selectedText = from < to ? editor.state.doc.textBetween(from, to, '\n') : '';
    const contextBefore = editor.state.doc.textBetween(Math.max(0, from - 240), from, '\n');
    const contextAfter = editor.state.doc.textBetween(to, Math.min(size, to + 240), '\n');
    return {
      from,
      to,
      selectedText,
      hasSelection: to > from,
      contextBefore,
      contextAfter,
    };
  }, [mode, editor]);

  const applyAgentEdit = useCallback(
    (opts: {
      action: 'replace_selection' | 'insert_at_cursor';
      markdown: string;
      position?: 'cursor' | 'end';
      expectedSelection?: string;
    }): MarkdownEditorAgentEditResult => {
      if (mode === 'split') {
        return (
          liveSourceRef.current?.applyAgentEdit(opts) ?? {
            ok: false,
            error: '分屏源码编辑器尚未就绪',
          }
        );
      }
      if (mode === 'preview') {
        return {
          ok: false,
          error: '当前为只读预览模式（preview），请先通过 editor_control 切换到 wysiwyg 或 split 模式再修改。',
        };
      }
      if (!editor || editor.isDestroyed) {
        return { ok: false, error: '富文本编辑器尚未就绪' };
      }

      const prevContent = doc.content;
      const { from, to } = editor.state.selection;
      const currentSelected = from < to ? editor.state.doc.textBetween(from, to, '\n') : '';

      if (opts.action === 'replace_selection') {
        if (to <= from) {
          return {
            ok: false,
            error: '当前没有选中文本，无法执行 replace_selection；请先让用户选中文本或改用 insert_at_cursor。',
          };
        }
        if (opts.expectedSelection !== undefined && currentSelected !== opts.expectedSelection) {
          return {
            ok: false,
            error: '选区在操作期间已发生变化，已取消替换以防误覆盖。请重新调用 get_editor_context 获取最新选区。',
          };
        }
      }

      const insertHtml = markdownToHtml(opts.markdown, true, doc.filePath);
      const isEndInsert = opts.action === 'insert_at_cursor' && opts.position === 'end';
      const insertFrom = isEndInsert ? Math.max(0, editor.state.doc.content.size - 1) : opts.action === 'replace_selection' ? from : to;
      const replaceTo = isEndInsert ? insertFrom : opts.action === 'replace_selection' ? to : to;

      const ok = editor
        .chain()
        .focus()
        .insertContentAt({ from: insertFrom, to: replaceTo }, insertHtml, { updateSelection: true })
        .run();

      if (!ok) {
        return { ok: false, error: '编辑器未能应用本次修改' };
      }

      const afterTo = Math.max(insertFrom, editor.state.selection.to);
      const tr = editor.state.tr.setMeta(agentHighlightPluginKey, {
        from: insertFrom,
        to: afterTo,
      });
      editor.view.dispatch(tr.scrollIntoView());

      // Sync markdown content upward immediately
      const nextMd = htmlToMarkdown(editor.getHTML(), doc.filePath);
      onContentChangeRef.current(nextMd);

      return {
        ok: true,
        oldText: opts.action === 'replace_selection' ? currentSelected : '',
        newText: opts.markdown,
        prevContent,
        prevSelectionFrom: from,
        prevSelectionTo: to,
        range: { from: insertFrom, to: afterTo },
      };
    },
    [mode, editor, doc.content, doc.filePath]
  );

  const clearAgentHighlight = useCallback(() => {
    if (mode === 'split') {
      liveSourceRef.current?.clearAgentHighlight();
      return;
    }
    if (editor && !editor.isDestroyed) {
      editor.view.dispatch(editor.state.tr.setMeta(agentHighlightPluginKey, { clear: true }));
    }
  }, [mode, editor]);

  const revertAgentEdit = useCallback(
    (review: AgentEditReviewState) => {
      if (review.mode === 'split' && mode === 'split' && liveSourceRef.current) {
        liveSourceRef.current.revertAgentEdit(
          review.prevContent,
          review.prevSelectionFrom,
          review.prevSelectionTo
        );
        return;
      }
      if (editor && !editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta(agentHighlightPluginKey, { clear: true }));
        if (mode === 'wysiwyg') {
          editor.commands.setContent(markdownToHtml(review.prevContent, true, doc.filePath), false);
        }
      }
      liveSourceRef.current?.clearAgentHighlight();
      onContentChangeRef.current(review.prevContent);
    },
    [mode, editor, doc.filePath]
  );

  useImperativeHandle(
    ref,
    () => ({
      undo: handleUndo,
      redo: handleRedo,
      jumpToLine,
      jumpToHeadingIndex,
      getSelectionSnapshot,
      applyAgentEdit,
      clearAgentHighlight,
      revertAgentEdit,
    }),
    [
      handleUndo,
      handleRedo,
      jumpToLine,
      jumpToHeadingIndex,
      getSelectionSnapshot,
      applyAgentEdit,
      clearAgentHighlight,
      revertAgentEdit,
    ]
  );

  const clearFormatPainter = useCallback(() => {
    setFormatPainter(null);
  }, []);

  const captureWysiwygFormatPainter = useCallback((ed: ReturnType<typeof useEditor>): CaptureFormatResult => {
    if (!ed || ed.isDestroyed || ed.state.selection.empty) {
      return { ok: false, reason: 'no_selection' };
    }
    if (ed.isActive('codeBlock')) {
      return {
        ok: true,
        snapshot: {
          heading: 'p',
          bold: false,
          italic: false,
          strike: false,
          highlight: false,
          code: false,
          listType: 'none',
          blockquote: false,
          codeBlock: true,
        },
      };
    }

    let heading: HeadingLevelValue = 'p';
    for (const lvl of [1, 2, 3, 4, 5, 6] as const) {
      if (ed.isActive('heading', { level: lvl })) {
        heading = `h${lvl}` as HeadingLevelValue;
        break;
      }
    }

    const blockquote = Boolean(ed.isActive('blockquote'));
    let listType: FormatPainterListType = 'none';
    if (ed.isActive('taskList')) listType = 'task';
    else if (ed.isActive('bulletList')) listType = 'bullet';
    else if (ed.isActive('orderedList')) listType = 'ordered';

    const { from, to } = ed.state.selection;
    let sampledMarks: ReadonlySet<string> | null = null;
    ed.state.doc.nodesBetween(from, to, (node) => {
      if (sampledMarks) return false;
      if (node.isText && node.text && node.text.trim().length > 0) {
        sampledMarks = new Set(node.marks.map((m) => m.type.name));
        return false;
      }
      return undefined;
    });

    const hasMark = (name: string) =>
      sampledMarks !== null ? sampledMarks.has(name) : Boolean(ed.isActive(name));

    const code = hasMark('code');
    const snapshot: FormatPainterSnapshot = {
      heading,
      bold: !code && hasMark('bold'),
      italic: !code && hasMark('italic'),
      strike: !code && hasMark('strike'),
      highlight: !code && hasMark('highlight'),
      code,
      listType,
      blockquote,
      codeBlock: false,
    };

    if (!hasAnyPaintableFormat(snapshot)) {
      return { ok: false, reason: 'no_format' };
    }
    return { ok: true, snapshot };
  }, []);

  const applyWysiwygFormatPainter = useCallback(
    (ed: ReturnType<typeof useEditor>, snapshot: FormatPainterSnapshot): boolean => {
      if (!ed || ed.isDestroyed) return false;
      const { empty } = ed.state.selection;
      if (empty && !hasBlockFormat(snapshot)) return false;

      if (snapshot.codeBlock) {
        let chain = ed.chain().focus();
        if (!empty) {
          chain = chain.unsetBold().unsetItalic().unsetStrike().unsetHighlight().unsetCode();
        }
        if (ed.isActive('blockquote')) chain = chain.toggleBlockquote();
        if (ed.isActive('taskList')) chain = chain.toggleTaskList();
        else if (ed.isActive('bulletList')) chain = chain.toggleBulletList();
        else if (ed.isActive('orderedList')) chain = chain.toggleOrderedList();
        chain.setCodeBlock().run();
        setToolbarTick((t) => t + 1);
        return true;
      }

      const targetInline = hasInlineFormat(snapshot);
      if (hasBlockFormat(snapshot)) {
        let chain = ed.chain().focus();
        if (ed.isActive('codeBlock')) {
          chain = chain.setParagraph();
        }

        const currentList: FormatPainterListType = ed.isActive('taskList')
          ? 'task'
          : ed.isActive('bulletList')
            ? 'bullet'
            : ed.isActive('orderedList')
              ? 'ordered'
              : 'none';

        if (snapshot.listType !== currentList) {
          if (snapshot.listType === 'none') {
            if (currentList === 'task') chain = chain.toggleTaskList();
            else if (currentList === 'bullet') chain = chain.toggleBulletList();
            else if (currentList === 'ordered') chain = chain.toggleOrderedList();
          } else if (snapshot.listType === 'task') {
            chain = chain.toggleTaskList();
          } else if (snapshot.listType === 'bullet') {
            chain = chain.toggleBulletList();
          } else if (snapshot.listType === 'ordered') {
            chain = chain.toggleOrderedList();
          }
        }

        if (Boolean(ed.isActive('blockquote')) !== snapshot.blockquote) {
          chain = chain.toggleBlockquote();
        }

        if (snapshot.listType === 'none') {
          if (snapshot.heading === 'p') {
            if (ed.isActive('heading')) chain = chain.setParagraph();
          } else {
            const lvl = Number(snapshot.heading[1]) as 1 | 2 | 3 | 4 | 5 | 6;
            chain = chain.setHeading({ level: lvl });
          }
        }

        chain.run();

        const applyMarksToRange = (selFrom: number, selTo: number, restoreEmptyPos?: number) => {
          let markChain = ed.chain().focus().setTextSelection({ from: selFrom, to: selTo });
          if (snapshot.code) {
            markChain = markChain.unsetBold().unsetItalic().unsetStrike().unsetHighlight().setCode();
          } else {
            markChain = markChain.unsetCode();
            markChain = snapshot.bold ? markChain.setBold() : markChain.unsetBold();
            markChain = snapshot.italic ? markChain.setItalic() : markChain.unsetItalic();
            markChain = snapshot.strike ? markChain.setStrike() : markChain.unsetStrike();
            markChain = snapshot.highlight ? markChain.setHighlight() : markChain.unsetHighlight();
          }
          if (typeof restoreEmptyPos === 'number') {
            markChain = markChain.setTextSelection(restoreEmptyPos);
          }
          markChain.run();
        };

        const postSel = ed.state.selection;
        if (!postSel.empty) {
          applyMarksToRange(postSel.from, postSel.to);
        } else {
          const { $from } = postSel;
          const blockStart = $from.start();
          const blockEnd = $from.end();
          if (
            blockEnd > blockStart &&
            (targetInline ||
              ed.isActive('bold') ||
              ed.isActive('italic') ||
              ed.isActive('strike') ||
              ed.isActive('highlight') ||
              ed.isActive('code'))
          ) {
            applyMarksToRange(blockStart, blockEnd, postSel.from);
          }
        }

        setToolbarTick((t) => t + 1);
        return true;
      }

      // Pure inline format snapshot
      let chain = ed.chain().focus();
      if (snapshot.code) {
        chain = chain.unsetBold().unsetItalic().unsetStrike().unsetHighlight().setCode();
      } else {
        chain = chain.unsetCode();
        chain = snapshot.bold ? chain.setBold() : chain.unsetBold();
        chain = snapshot.italic ? chain.setItalic() : chain.unsetItalic();
        chain = snapshot.strike ? chain.setStrike() : chain.unsetStrike();
        chain = snapshot.highlight ? chain.setHighlight() : chain.unsetHighlight();
      }
      chain.run();
      setToolbarTick((t) => t + 1);
      return true;
    },
    []
  );

  const applyFormatPainterNow = useCallback(() => {
    const fp = formatPainterRef.current;
    if (!fp) return;
    let applied = false;
    if (modeRef.current === 'split') {
      applied = Boolean(liveSourceRef.current?.applyFormatPainter(fp.snapshot));
    } else if (modeRef.current === 'wysiwyg') {
      applied = applyWysiwygFormatPainter(editorRef.current, fp.snapshot);
    }
    if (applied && fp.mode === 'single') {
      setFormatPainter(null);
      showImageTip(`已应用格式：${fp.summary}`, 'success', 2200);
    }
  }, [applyWysiwygFormatPainter, showImageTip]);

  const handleFormatPainterClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const current = formatPainterRef.current;
      if (current) {
        const elapsed = Date.now() - formatPainterActivatedAtRef.current;
        if (current.mode === 'single' && (e.detail >= 2 || elapsed < 450)) {
          setFormatPainter({ ...current, mode: 'locked' });
          return;
        }
        setFormatPainter(null);
        return;
      }

      const result: CaptureFormatResult =
        modeRef.current === 'split'
          ? (liveSourceRef.current?.captureFormatPainter() ?? { ok: false, reason: 'no_selection' })
          : captureWysiwygFormatPainter(editorRef.current);

      if (!result.ok) {
        if (result.reason === 'no_format') {
          showImageTip('未选中格式：当前选区无可用格式，请先选中带格式的文本', 'warning', 3200);
        } else {
          showImageTip('未选中内容：请先选中带格式的文本，再点击格式刷', 'warning', 3200);
        }
        return;
      }

      if (imageTipTimerRef.current) {
        clearTimeout(imageTipTimerRef.current);
        imageTipTimerRef.current = null;
      }
      setImageTip(null);
      formatPainterActivatedAtRef.current = Date.now();
      setFormatPainter({
        snapshot: result.snapshot,
        mode: e.detail >= 2 ? 'locked' : 'single',
        summary: describeFormatPainterSnapshot(result.snapshot) || '自定义格式',
      });
    },
    [captureWysiwygFormatPainter, showImageTip]
  );

  // Auto-exit format painter on doc switch or mode switch
  useEffect(() => {
    setFormatPainter(null);
  }, [doc.tabId, mode]);

  // Escape exits format painter first (before fullscreen exit)
  useEffect(() => {
    if (!formatPainter) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFormatPainter(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [formatPainter]);

  // Apply format painter on mouseup inside WYSIWYG editor
  useEffect(() => {
    if (!formatPainter || mode !== 'wysiwyg') return;
    const container = editorContainerRef.current;
    if (!container) return;
    let startedInEditor = false;
    let rafId: number | null = null;

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      startedInEditor = true;
    };
    const onMouseUp = () => {
      if (!startedInEditor) return;
      startedInEditor = false;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        applyFormatPainterNow();
      });
    };

    container.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      container.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [formatPainter, mode, applyFormatPainterNow]);

  const currentHeadingValue = useMemo(() => {
    if (mode === 'split') {
      return splitFormats.heading;
    }
    if (mode !== 'wysiwyg' || !editor) return 'p';
    for (const lvl of [1, 2, 3, 4, 5, 6] as const) {
      if (editor.isActive('heading', { level: lvl })) return `h${lvl}`;
    }
    return 'p';
  }, [mode, editor, editor?.state.selection, splitFormats.heading, toolbarTick]);

  const activeTableState = useMemo<ActiveTableState>(() => {
    if (mode === 'preview') return EMPTY_TABLE_STATE;
    if (mode === 'split') return splitTableState;
    return getWysiwygTableState(editor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, splitTableState, editor, toolbarTick]);

  const activeWysiwygTableEl = useMemo<HTMLTableElement | null>(() => {
    if (mode !== 'wysiwyg' || !editor || editor.isDestroyed) return null;
    if (hoveredTableEl && hoveredTableEl.isConnected) return hoveredTableEl;
    if (!activeTableState.inTable) return null;
    try {
      const domNode = editor.view.domAtPos(editor.state.selection.from).node;
      const tbl =
        domNode instanceof HTMLElement ? domNode.closest('table') : domNode.parentElement?.closest('table');
      return tbl instanceof HTMLTableElement ? tbl : null;
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, editor, hoveredTableEl, activeTableState.inTable, toolbarTick]);

  useEffect(() => {
    return () => {
      if (tableHideTimerRef.current) clearTimeout(tableHideTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setTableContextMenu(null);
    setHoveredTableEl(null);
  }, [mode, doc.tabId]);

  const serializeTableWithTurndown = useCallback((tableEl: HTMLTableElement) => {
    const td = createTurndown(docPathRef.current);
    return serializeTableElementToMarkdown(tableEl, (cellHtml) => td.turndown(cellHtml));
  }, []);

  const handleInsertTableGrid = useCallback((rows: number, cols: number) => {
    if (modeRef.current === 'wysiwyg') {
      editorRef.current?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
    } else if (modeRef.current === 'split') {
      liveSourceRef.current?.insertTableGrid(rows, cols);
    }
  }, []);

  const handleTableAction = useCallback(
    (action: TableActionId) => {
      const activeMode = modeRef.current;
      let res: { ok: boolean; copiedText?: string; message?: string } = { ok: false };

      if (activeMode === 'wysiwyg' && editorRef.current && !editorRef.current.isDestroyed) {
        res = runWysiwygTableAction(editorRef.current, action, {
          tableEl: tableContextMenu?.tableEl || activeWysiwygTableEl,
          serializeTable: serializeTableWithTurndown,
        });
        if (res.ok && action !== 'copyMarkdown') {
          setToolbarTick((t) => t + 1);
        }
      } else if (activeMode === 'split') {
        res = liveSourceRef.current?.runTableAction(action) || { ok: false };
      }

      if (res.copiedText) {
        if (navigator.clipboard?.writeText) {
          navigator.clipboard
            .writeText(res.copiedText)
            .then(() => showImageTip(res.message || '已复制表格 Markdown', 'success', 2600))
            .catch(() => showImageTip('复制失败，请检查系统剪贴板权限', 'warning', 3200));
        } else {
          showImageTip('当前环境不支持自动复制剪贴板', 'warning', 3200);
        }
      } else if (res.ok && res.message) {
        showImageTip(res.message, 'info', 2200);
      }
    },
    [activeWysiwygTableEl, serializeTableWithTurndown, showImageTip, tableContextMenu?.tableEl]
  );

  const handleAppendRowEdge = useCallback((tableEl: HTMLTableElement) => {
    if (!editorRef.current || editorRef.current.isDestroyed) return;
    if (appendRowAtTableBottom(editorRef.current, tableEl)) {
      setToolbarTick((t) => t + 1);
    }
  }, []);

  const handleAppendColEdge = useCallback((tableEl: HTMLTableElement) => {
    if (!editorRef.current || editorRef.current.isDestroyed) return;
    if (appendColAtTableRight(editorRef.current, tableEl)) {
      setToolbarTick((t) => t + 1);
    }
  }, []);

  const handleEditorMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (modeRef.current !== 'wysiwyg') return;
      const target = e.target as HTMLElement | null;
      const tbl = target?.closest('.ProseMirror table');
      if (tbl instanceof HTMLTableElement) {
        if (tableHideTimerRef.current) {
          clearTimeout(tableHideTimerRef.current);
          tableHideTimerRef.current = null;
        }
        setHoveredTableEl((prev) => (prev === tbl ? prev : tbl));
      } else if (!tableHandleHoveringRef.current && hoveredTableEl) {
        if (!tableHideTimerRef.current) {
          tableHideTimerRef.current = setTimeout(() => {
            tableHideTimerRef.current = null;
            if (!tableHandleHoveringRef.current) setHoveredTableEl(null);
          }, 120);
        }
      }
    },
    [hoveredTableEl]
  );

  const handleEditorMouseLeave = useCallback(() => {
    if (tableHideTimerRef.current) clearTimeout(tableHideTimerRef.current);
    tableHideTimerRef.current = setTimeout(() => {
      tableHideTimerRef.current = null;
      if (!tableHandleHoveringRef.current) setHoveredTableEl(null);
    }, 120);
  }, []);

  const handleTableHandleKeepAlive = useCallback((hovering: boolean) => {
    tableHandleHoveringRef.current = hovering;
    if (hovering && tableHideTimerRef.current) {
      clearTimeout(tableHideTimerRef.current);
      tableHideTimerRef.current = null;
    } else if (!hovering) {
      tableHideTimerRef.current = setTimeout(() => {
        tableHideTimerRef.current = null;
        if (!tableHandleHoveringRef.current) setHoveredTableEl(null);
      }, 120);
    }
  }, []);

  const handleWysiwygContextMenu = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (modeRef.current !== 'wysiwyg' || e.shiftKey) return;
    const target = e.target as HTMLElement | null;
    const cellEl = target?.closest('.ProseMirror td, .ProseMirror th');
    if (!(cellEl instanceof HTMLTableCellElement)) return;
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    focusCellFromDomElement(ed, cellEl);
    setToolbarTick((t) => t + 1);
    e.preventDefault();
    e.stopPropagation();
    const tbl = cellEl.closest('table');
    setTableContextMenu({
      x: e.clientX,
      y: e.clientY,
      tableEl: tbl instanceof HTMLTableElement ? tbl : null,
    });
  }, []);

  function handleHeadingSelect(val: string) {
    if (mode === 'split') {
      liveSourceRef.current?.setHeading(val as HeadingLevelValue);
      return;
    }
    if (mode === 'wysiwyg' && editor) {
      if (val === 'p') {
        editor.chain().focus().setParagraph().run();
      } else {
        const lvl = Number(val.replace('h', '')) as 1 | 2 | 3 | 4 | 5 | 6;
        editor.chain().focus().toggleHeading({ level: lvl }).run();
      }
    }
  }

  function handlePreviewClick(e: React.MouseEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement | null;
    const linkEl = target?.closest('a') as HTMLAnchorElement | null;
    if (!linkEl) return;
    const wikiTarget = linkEl.getAttribute('data-wiki-target');
    const href = linkEl.getAttribute('href') || '';
    if (wikiTarget || href.startsWith('#crystal-wiki-')) {
      e.preventDefault();
      onSelectWikiLink(wikiTarget || href.replace(/^#crystal-wiki-/, ''));
      return;
    }
    if (/^(https?:|mailto:)/i.test(href)) {
      e.preventDefault();
      void window.crystalAPI.openExternal(href);
      return;
    }
    if (href && !href.startsWith('#')) {
      e.preventDefault();
      onSelectWikiLink(href);
    }
  }

  const previewHtml = useMemo(() => markdownToHtml(doc.content, false, doc.filePath), [doc.content, doc.filePath]);
  const forwardLinks = useMemo(() => extractForwardLinks(doc.content), [doc.content]);
  const stats = useMemo(() => countMarkdownStats(doc.content), [doc.content]);

  const { displayTitleStem, displayTitleExt } = useMemo(() => {
    const raw = (titleInput || doc.title || '未命名文档').trim();
    const extMatch = raw.match(/^(.*?)(\.(?:md|markdown|mdown|mkd|mkdn|mdx))$/i);
    if (extMatch && extMatch[1]) {
      return { displayTitleStem: extMatch[1], displayTitleExt: extMatch[2] };
    }
    if (doc.filePath) {
      const fileExtMatch = doc.filePath.match(/(\.(?:md|markdown|mdown|mkd|mkdn|mdx))$/i);
      if (fileExtMatch) {
        return { displayTitleStem: raw, displayTitleExt: fileExtMatch[1] };
      }
    }
    return { displayTitleStem: raw, displayTitleExt: '.md' };
  }, [titleInput, doc.title, doc.filePath]);

  const commitInlineTitle = useCallback(() => {
    const trimmed = titleInput.trim();
    if (!trimmed) {
      setTitleInput(titleBeforeEditRef.current);
      setTitleEditing(false);
      return;
    }
    if (doc.filePath && trimmed !== doc.title) {
      void onRenameFile(doc.filePath, trimmed);
    }
    setTitleEditing(false);
  }, [doc.filePath, doc.title, onRenameFile, titleInput]);

  const viewModeOptions = [
    { key: 'split' as const, label: '分屏源码', shortcut: 'Mod+2', Icon: Columns2 },
    { key: 'wysiwyg' as const, label: '所见即所得', shortcut: 'Mod+1', Icon: Pencil },
    { key: 'preview' as const, label: '阅读预览', shortcut: 'Mod+3', Icon: Eye },
  ];
  const currentViewOption = viewModeOptions.find((o) => o.key === mode) ?? viewModeOptions[0];

  const viewModeSwitcher = (
    <div ref={viewMenuWrapRef} data-wiki-view-switcher="true" className="relative inline-flex shrink-0">
      <FloatingTooltip
        label={`视图模式：${currentViewOption.label}`}
        shortcut={formatShortcut(isMac, currentViewOption.shortcut)}
        placement="bottom"
      >
        <button
          type="button"
          data-wiki-view-trigger="true"
          aria-label={`视图模式：${currentViewOption.label}`}
          aria-haspopup="menu"
          aria-expanded={viewMenuOpen}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setHeadingMenuOpen(false);
            setDocLinkMenuOpen(false);
            setViewMenuOpen((v) => !v);
          }}
          className={`inline-flex items-center gap-0.5 rounded p-1.5 text-gray-700 transition hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10 ${
            viewMenuOpen ? 'bg-gray-100 dark:bg-white/10' : ''
          }`}
        >
          <currentViewOption.Icon className="h-3.5 w-3.5" aria-hidden="true" />
          <ChevronDown className="h-2.5 w-2.5 opacity-60" aria-hidden="true" />
        </button>
      </FloatingTooltip>
      {viewMenuOpen && (
        <div
          role="menu"
          aria-label="视图模式"
          className="absolute left-0 top-full z-40 mt-1.5 flex flex-col gap-0.5 rounded-xl border border-gray-200 bg-white p-1 shadow-lg"
        >
          {viewModeOptions.map(({ key, label, shortcut, Icon }) => (
            <FloatingTooltip key={key} label={label} shortcut={formatShortcut(isMac, shortcut)} placement="right">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={mode === key}
                aria-label={label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  handleModeSwitch(key);
                  setViewMenuOpen(false);
                }}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition ${
                  mode === key
                    ? 'bg-gray-900 text-white'
                    : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </FloatingTooltip>
          ))}
        </div>
      )}
    </div>
  );

  // Breadcrumb path relative to workspace root
  const breadcrumbSegments = useMemo(() => {
    if (!doc.filePath) return ['未命名草稿'];
    if (!workspaceRoot) return [doc.filePath];
    const normRoot = workspaceRoot.replace(/\\/g, '/').replace(/\/$/, '');
    const normFile = doc.filePath.replace(/\\/g, '/');
    if (normFile.startsWith(`${normRoot}/`)) {
      return normFile.slice(normRoot.length + 1).split('/').slice(0, -1);
    }
    return [doc.filePath];
  }, [doc.filePath, workspaceRoot]);

  const folderMap = useMemo(() => new Map(workspaceFolders.map((f) => [f.path, f])), [workspaceFolders]);
  const currentDocFolderPath = useMemo(() => {
    if (!doc.filePath) return '';
    return workspaceDocs.find((d) => d.path === doc.filePath)?.folderPath || '';
  }, [doc.filePath, workspaceDocs]);

  function renderOutlineNodes(nodes: OutlineTreeNode[], depth: number): React.ReactNode {
    return nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isCollapsed = hasChildren && collapsedOutlineKeys.has(node.key);
      const isActiveItem = activeOutlineIndex === node.item.index;
      return (
        <div key={node.key}>
          <div
            style={{ paddingLeft: `${Math.min(depth, 5) * 12 + 4}px` }}
            className={`group flex items-start gap-0.5 rounded-md pr-1.5 transition ${
              isActiveItem
                ? 'bg-gray-100 ring-1 ring-inset ring-gray-300/90'
                : 'hover:bg-gray-100/80'
            }`}
          >
            {hasChildren ? (
              <button
                type="button"
                aria-expanded={!isCollapsed}
                title={isCollapsed ? '展开子标题' : '折叠子标题'}
                onClick={() => toggleOutlineNode(node.key)}
                className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded text-gray-400 hover:bg-gray-200 hover:text-gray-900"
              >
                {isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            ) : (
              <span className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <button
              type="button"
              onClick={() => handleJumpToHeading(node.item)}
              className={`flex min-w-0 flex-1 items-start gap-1.5 py-1 text-left text-xs ${
                isActiveItem ? 'font-semibold text-gray-900' : 'text-gray-700 group-hover:text-gray-900'
              }`}
              title={node.item.text}
            >
              <span className={`mt-0.5 shrink-0 font-mono text-[10px] ${isActiveItem ? 'text-gray-600' : 'text-gray-400'}`}>
                H{node.item.level}
              </span>
              <span className="min-w-0 flex-1 break-words leading-snug">{node.item.text}</span>
              {isCollapsed && (
                <span
                  title={`已折叠 ${node.descendantCount} 个子标题`}
                  className="mt-0.5 shrink-0 rounded bg-gray-100 px-1 py-px font-mono text-[10px] text-gray-500"
                >
                  +{node.descendantCount}
                </span>
              )}
            </button>
          </div>
          {hasChildren && !isCollapsed && renderOutlineNodes(node.children, depth + 1)}
        </div>
      );
    });
  }

  const outlineSidebar = (
    <aside
      aria-label="文档大纲"
      data-collapsed={outlineOpen ? 'false' : 'true'}
      data-from-dock={outlineEnterFromDock ? 'true' : undefined}
      data-collapsing-to-dock={outlineCollapsingToDock ? 'true' : undefined}
      style={outlineOpen ? { width: `${outlineWidth}px` } : undefined}
      className={`lj-wiki-panel ${resizingPanel ? 'lj-wiki-panel-resizing' : ''} relative z-10 shrink-0 self-stretch border-r border-gray-200 bg-white hover:z-30 focus-within:z-30 ${
        outlineOpen ? '' : 'w-10'
      } ${outlineCollapsingToDock ? 'lj-outline-tucking' : ''}`}
    >
      <div
        className={`flex min-h-0 flex-col ${
          isFullscreen ? 'sticky top-0 max-h-[calc(100vh-1.5rem)]' : 'h-full'
        } ${outlineOpen ? 'px-2.5 py-2' : 'p-1'}`}
      >
      <div className="flex shrink-0 items-center justify-between gap-1">
        <div
          className={`flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            outlineOpen
              ? 'flex-1 translate-x-0 opacity-100'
              : 'pointer-events-none max-w-0 -translate-x-2 opacity-0'
          }`}
          aria-hidden={!outlineOpen}
        >
          <ListTree className="h-3.5 w-3.5 shrink-0 text-gray-500" />
          <span className="truncate text-xs font-semibold text-gray-800">
            文档大纲 ({outlineItems.length})
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {outlineOpen && onCollapseAllLeftPanels && (
            <FloatingTooltip label="一键收起目录与大纲" placement="bottom" className="shrink-0">
              <button
                type="button"
                aria-label="一键收起目录与大纲"
                onClick={onCollapseAllLeftPanels}
                className="lj-panel-toggle-neutral flex h-7 w-7 items-center justify-center rounded-lg transition-colors duration-200 active:scale-95"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </button>
            </FloatingTooltip>
          )}
          <PanelToggleIconButton
            expanded={outlineOpen}
            onToggle={onToggleOutline}
            initialPulse={outlineEnterFromDock}
            expandLabel="展开文档大纲"
            collapseLabel="收起文档大纲"
            shortcut={formatShortcut(isMac, 'Mod+Shift+\\')}
            expandIcon={<OutlineExpandIcon className="h-4 w-4" />}
            collapseIcon={<OutlineCollapseIcon className="h-4 w-4" />}
          />
        </div>
      </div>

      <div
        aria-hidden={!outlineOpen}
        inert={!outlineOpen}
        className={`lj-wiki-panel-body grid min-h-0 flex-initial ${
          outlineOpen ? 'grid-rows-[1fr] opacity-100' : 'pointer-events-none grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="flex min-h-0 flex-col overflow-hidden">
          <div
            className={`flex min-h-0 w-full min-w-0 flex-1 flex-col pt-2 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              outlineOpen ? 'translate-x-0' : '-translate-x-2'
            }`}
          >
            <div className="mb-1.5 border-t border-gray-100" />
            {outlineTree.collapsibleKeys.length > 0 && (
              <div className="mb-1.5 flex shrink-0 flex-wrap items-center gap-1 border-b border-gray-100 px-0.5 pb-1.5 text-[10px]">
                <span className="mr-0.5 shrink-0 text-gray-400">层级</span>
                {outlineTree.parentLevels.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => foldOutlineToLevel(lvl)}
                    title={`折叠至仅显示 H${lvl} 及以上标题`}
                    className={`rounded px-1.5 py-0.5 font-mono transition ${
                      activeFoldLevel === lvl
                        ? 'bg-gray-900 text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    H{lvl}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => foldOutlineToLevel('all')}
                  title="展开全部标题"
                  className={`ml-auto shrink-0 rounded px-1.5 py-0.5 transition ${
                    activeFoldLevel === 'all'
                      ? 'bg-gray-900 text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  全部
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain px-0.5">
              {renderOutlineNodes(outlineTree.roots, 0)}
              {outlineItems.length === 0 && (
                <p className="py-4 text-center text-[11px] text-gray-400">
                  文中暂无标题，使用标题样式可自动生成大纲
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
      </div>
    </aside>
  );

  return (
    <div className="flex min-h-0 flex-1 gap-0 overflow-hidden bg-white">
      {/* Sticky Left Document Outline (hidden when merged into unified collapsed rail) */}
      {!hideCollapsedOutlineRail && outlineSidebar}
      {!hideCollapsedOutlineRail && outlineOpen && !isFullscreen && (
        <ResizeHandle
          label="拖拽调整文档大纲宽度"
          onResizeStateChange={onResizeStateChange}
          onResizeDelta={onResizeOutline}
        />
      )}

      {/* Main Editor Column */}
      <div
        ref={editorScrollRef}
        data-editor-scroll="true"
        className={
          isFullscreen
            ? 'fixed inset-0 z-40 overflow-y-auto scroll-pt-16 scroll-pb-10 bg-[#FAFAFA] px-3 py-3 sm:px-5'
            : 'min-w-0 flex-1 overflow-y-auto scroll-pt-16 scroll-pb-10 bg-white'
        }
      >
        <div
          className={
            isFullscreen
              ? 'mx-auto flex min-h-full w-full max-w-7xl items-stretch overflow-clip rounded-xl border border-gray-200 bg-white shadow-sm'
              : 'flex min-h-full flex-col'
          }
        >
          {isFullscreen && outlineSidebar}

          <div className="flex min-w-0 flex-1 flex-col bg-white">
            {/* Document Header: Compact Path Breadcrumb with Inline Editable Filename & Actions */}
            <div className="space-y-1.5 border-b border-gray-200 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                {workspaceRoot ? (
                  <>
                    <span className="shrink-0 font-medium text-gray-700">{workspaceRoot.split(/[\\/]/).pop()}</span>
                    {breadcrumbSegments.map((seg, i) => (
                      <React.Fragment key={`${seg}-${i}`}>
                        <ChevronRight className="h-3 w-3 shrink-0 text-gray-400" />
                        <span className="shrink-0 font-medium text-gray-700">{seg}</span>
                      </React.Fragment>
                    ))}
                  </>
                ) : (
                  <span className="shrink-0 text-gray-500" title={doc.filePath || '未保存草稿'}>
                    {doc.filePath ? doc.filePath.replace(/[\\/][^\\/]+$/, '') : '未命名草稿'}
                  </span>
                )}
                <ChevronRight className="h-3 w-3 shrink-0 text-gray-400" />
                {titleEditing ? (
                  <span
                    data-wiki-inline-title-editor="true"
                    className="inline-flex min-w-0 max-w-full items-center rounded-md border border-blue-400 bg-white px-1.5 py-0.5 shadow-2xs ring-2 ring-blue-100 dark:border-blue-500/70 dark:bg-zinc-900 dark:ring-blue-500/20"
                  >
                    <FileText className="mr-1 h-3 w-3 shrink-0 text-blue-600/80 dark:text-blue-400" aria-hidden="true" />
                    <input
                      ref={titleInputRef}
                      type="text"
                      aria-label="文档文件名"
                      value={titleInput}
                      size={Math.max(8, Math.min(48, (titleInput || '').length + 2))}
                      onChange={(e) => setTitleInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          commitInlineTitle();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          setTitleInput(titleBeforeEditRef.current);
                          setTitleEditing(false);
                        }
                      }}
                      onBlur={commitInlineTitle}
                      className="min-w-[5rem] max-w-[min(360px,52vw)] bg-transparent text-[12px] font-semibold text-gray-900 focus:outline-none dark:text-zinc-100"
                    />
                    {!/\.(?:md|markdown|mdown|mkd|mkdn|mdx)$/i.test((titleInput || '').trim()) && (
                      <span className="shrink-0 font-mono text-[11px] font-normal text-gray-400">
                        {displayTitleExt}
                      </span>
                    )}
                  </span>
                ) : (
                  <FloatingTooltip
                    label={doc.filePath ? '点击修改文件名' : '点击设置文件名（保存时生效）'}
                    placement="bottom"
                  >
                    <button
                      type="button"
                      data-wiki-inline-title="true"
                      onClick={() => {
                        titleBeforeEditRef.current = titleInput || doc.title || '';
                        setTitleEditing(true);
                      }}
                      className="group inline-flex min-w-0 max-w-[min(420px,58vw)] cursor-text items-center gap-1 rounded-md px-1.5 py-0.5 text-left transition hover:bg-gray-100 dark:hover:bg-white/10"
                    >
                      <FileText className="h-3 w-3 shrink-0 text-blue-600/75 dark:text-blue-400" aria-hidden="true" />
                      <span className="truncate text-[12px] font-semibold text-gray-900 dark:text-zinc-100">
                        {displayTitleStem}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] font-normal text-gray-400">
                        {displayTitleExt}
                      </span>
                    </button>
                  </FloatingTooltip>
                )}
                {!workspaceRoot && doc.filePath && (
                  <button
                    type="button"
                    onClick={() => onOpenContainingWorkspace(doc.filePath!)}
                    className="ml-1 inline-flex shrink-0 items-center gap-1 rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10px] font-medium text-gray-700 hover:bg-gray-100"
                  >
                    <FolderOpen className="h-3 w-3 text-gray-500" /> 作为工作区打开目录
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <div ref={exportWrapRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setExportMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                  >
                    <Download className="h-3.5 w-3.5 text-gray-500" /> 导出
                    <ChevronDown className="h-3 w-3 text-gray-400" />
                  </button>
                  {exportMenuOpen && (
                    <div className="absolute right-0 top-full z-30 mt-1 w-36 rounded-xl border border-gray-200 bg-white p-1 shadow-lg">
                      <button
                        type="button"
                        onClick={() => {
                          setExportMenuOpen(false);
                          void onExportHtml();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-gray-700 hover:bg-gray-50"
                      >
                        <FileCode2 className="h-3.5 w-3.5 text-gray-500" /> 导出为 HTML
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExportMenuOpen(false);
                          void onExportPdf();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-gray-700 hover:bg-gray-50"
                      >
                        <FileText className="h-3.5 w-3.5 text-gray-500" /> 导出为 PDF
                      </button>
                    </div>
                  )}
                </div>

                <FloatingTooltip
                  label={isFullscreen ? '退出全屏专注' : '全屏专注写作'}
                  shortcut={isFullscreen ? 'Esc' : formatShortcut(isMac, 'Mod+Shift+F')}
                  placement="bottom"
                >
                  <button
                    type="button"
                    onClick={onToggleFullscreen}
                    aria-label={isFullscreen ? '退出全屏专注' : '全屏专注写作'}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      isFullscreen
                        ? 'border-gray-900 bg-gray-900 text-white hover:bg-gray-800'
                        : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                    <span>{isFullscreen ? '退出全屏' : '全屏'}</span>
                  </button>
                </FloatingTooltip>

                {doc.filePath && (
                  <FloatingTooltip label="移入系统废纸篓" placement="bottom">
                    <button
                      type="button"
                      aria-label="移入废纸篓"
                      onClick={() => onTrashFile(doc.filePath!, doc.title)}
                      className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> 删除
                    </button>
                  </FloatingTooltip>
                )}
              </div>
            </div>

            {/* External Modification Conflict Banner */}
            {doc.externallyModified && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <span>检测到磁盘上的文件已被其他程序修改，当前编辑器有未保存改动：</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onReloadFromDisk()}
                    className="inline-flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-amber-700"
                  >
                    <RefreshCw className="h-3 w-3" /> 重新加载磁盘版本
                  </button>
                  <button
                    type="button"
                    onClick={onKeepLocalOverDisk}
                    className="rounded border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                  >
                    保留当前编辑
                  </button>
                </div>
              </div>
            )}
            </div>

            {/* Sticky Floating Rounded-Card Formatting Toolbar */}
            {mode !== 'preview' && (
              <div className="lj-wiki-toolbar-dock">
                <div className="lj-wiki-toolbar-card">
                <div
                  role="toolbar"
                  aria-label="Markdown 编辑工具栏"
                  data-wiki-format-toolbar="true"
                  className="flex flex-wrap items-center gap-1 px-2.5 py-1.5 text-xs"
                >
                {viewModeSwitcher}
                <span className="mx-0.5 h-4 w-px bg-gray-200" aria-hidden="true" />
                <FloatingTooltip label="撤销" shortcut={formatShortcut(isMac, 'Mod+Z')} placement="bottom">
                  <button
                    type="button"
                    disabled={!canUndo}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleUndo}
                    aria-label="撤销"
                    className="rounded p-1.5 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-35 disabled:hover:bg-transparent dark:hover:bg-white/10"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                </FloatingTooltip>
                <FloatingTooltip label="重做" shortcut={formatShortcut(isMac, 'Mod+Shift+Z')} placement="bottom">
                  <button
                    type="button"
                    disabled={!canRedo}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleRedo}
                    aria-label="重做"
                    className="rounded p-1.5 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-35 disabled:hover:bg-transparent dark:hover:bg-white/10"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                </FloatingTooltip>

                <FloatingTooltip
                  label={
                    !formatPainter
                      ? '格式刷（单击刷一次，双击连续刷）'
                      : formatPainter.mode === 'locked'
                        ? `格式刷连续模式：${formatPainter.summary}（点击或按 Esc 退出）`
                        : `格式刷已开启：${formatPainter.summary}（双击可连续刷，点击或按 Esc 退出）`
                  }
                  placement="bottom"
                >
                  <button
                    type="button"
                    aria-label="格式刷"
                    aria-pressed={Boolean(formatPainter)}
                    data-format-painter-mode={formatPainter ? formatPainter.mode : 'off'}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleFormatPainterClick}
                    className={`inline-flex items-center justify-center rounded p-1.5 transition ${
                      formatPainter?.mode === 'locked'
                        ? 'bg-blue-600 text-white ring-2 ring-blue-300'
                        : formatPainter
                          ? 'bg-blue-100 text-blue-700 ring-1 ring-blue-300'
                          : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10'
                    }`}
                  >
                    <PaintRoller className="h-3.5 w-3.5" />
                  </button>
                </FloatingTooltip>

                <span className="mx-0.5 h-4 w-px bg-gray-200" aria-hidden="true" />

                {/* Heading Dropdown (正文 + H1~H6, custom menu avoids sticky select scroll-jump) */}
                <div ref={headingMenuWrapRef} className="relative inline-flex shrink-0">
                  <FloatingTooltip label="标题级别（正文 / H1–H6）" shortcut={formatShortcut(isMac, 'Mod+Alt+1..6')} placement="bottom">
                    <button
                      type="button"
                      data-wiki-heading-trigger="true"
                      aria-label="标题级别"
                      aria-haspopup="menu"
                      aria-expanded={headingMenuOpen}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setViewMenuOpen(false);
                        setDocLinkMenuOpen(false);
                        setHeadingMenuOpen((v) => !v);
                      }}
                      className={`inline-flex items-center gap-1 rounded border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 transition hover:bg-gray-50 ${
                        headingMenuOpen ? 'border-gray-400 bg-gray-50' : ''
                      }`}
                    >
                      <span>
                        {currentHeadingValue === 'p' ? '正文' : currentHeadingValue.toUpperCase()}
                      </span>
                      <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                    </button>
                  </FloatingTooltip>
                  {headingMenuOpen && (
                    <div
                      role="menu"
                      aria-label="标题级别"
                      className="absolute left-0 top-full z-40 mt-1.5 w-36 rounded-xl border border-gray-200 bg-white p-1 shadow-lg"
                    >
                      {[
                        { value: 'p', label: '正文', cls: 'text-xs font-normal' },
                        { value: 'h1', label: 'H1 一级标题', cls: 'text-sm font-bold' },
                        { value: 'h2', label: 'H2 二级标题', cls: 'text-[13px] font-bold' },
                        { value: 'h3', label: 'H3 三级标题', cls: 'text-xs font-semibold' },
                        { value: 'h4', label: 'H4 四级标题', cls: 'text-xs font-medium' },
                        { value: 'h5', label: 'H5 五级标题', cls: 'text-[11px] font-medium' },
                        { value: 'h6', label: 'H6 六级标题', cls: 'text-[11px] font-normal text-gray-500' },
                      ].map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          role="menuitemradio"
                          aria-checked={currentHeadingValue === opt.value}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            handleHeadingSelect(opt.value);
                            setHeadingMenuOpen(false);
                          }}
                          className={`flex w-full items-center rounded-lg px-2.5 py-1.5 text-left transition ${opt.cls} ${
                            currentHeadingValue === opt.value
                              ? 'bg-gray-900 text-white'
                              : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <span className="mx-0.5 h-4 w-px bg-gray-200" aria-hidden="true" />

                {[
                  {
                    label: '加粗 (**文本**)',
                    shortcut: formatShortcut(isMac, 'Mod+B'),
                    icon: <Bold className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('bold'))
                        : splitFormats.bold,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleBold().run()
                        : liveSourceRef.current?.toggleInline('**', '加粗文本'),
                  },
                  {
                    label: '斜体 (*文本*)',
                    shortcut: formatShortcut(isMac, 'Mod+I'),
                    icon: <Italic className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('italic'))
                        : splitFormats.italic,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleItalic().run()
                        : liveSourceRef.current?.toggleInline('*', '斜体文本'),
                  },
                  {
                    label: '删除线 (~~文本~~)',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+X'),
                    icon: <Strikethrough className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('strike'))
                        : splitFormats.strike,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleStrike().run()
                        : liveSourceRef.current?.toggleInline('~~', '删除文本'),
                  },
                  {
                    label: '高亮显示 (==文本==)',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+H'),
                    icon: <Highlighter className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('highlight'))
                        : splitFormats.highlight,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleHighlight().run()
                        : liveSourceRef.current?.toggleInline('==', '高亮内容'),
                  },
                  {
                    label: '行内代码 (`code`)',
                    shortcut: formatShortcut(isMac, 'Mod+E'),
                    icon: <Code className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('code'))
                        : splitFormats.code,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleCode().run()
                        : liveSourceRef.current?.toggleInline('`', 'code'),
                  },
                ].map((btn) => (
                  <FloatingTooltip key={btn.label} label={btn.label} shortcut={btn.shortcut} placement="bottom">
                    <button
                      type="button"
                      aria-label={btn.label}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={btn.onClick}
                      className={`inline-flex items-center justify-center rounded p-1.5 transition ${
                        btn.active ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10'
                      }`}
                    >
                      {btn.icon}
                    </button>
                  </FloatingTooltip>
                ))}

                <span className="mx-0.5 h-4 w-px bg-gray-200" aria-hidden="true" />

                {[
                  {
                    label: '无序列表 (- )',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+8'),
                    icon: <List className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('bulletList'))
                        : splitFormats.bulletList,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleBulletList().run()
                        : liveSourceRef.current?.toggleLinePrefix('bullet'),
                  },
                  {
                    label: '有序列表 (1. )',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+7'),
                    icon: <ListOrdered className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('orderedList'))
                        : splitFormats.orderedList,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleOrderedList().run()
                        : liveSourceRef.current?.toggleLinePrefix('ordered'),
                  },
                  {
                    label: '待办列表 (- [ ] )',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+9'),
                    icon: <ListTodo className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('taskList'))
                        : splitFormats.taskList,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleTaskList().run()
                        : liveSourceRef.current?.toggleLinePrefix('task'),
                  },
                  {
                    label: '引用块 (> )',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+B'),
                    icon: <Quote className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('blockquote'))
                        : splitFormats.blockquote,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleBlockquote().run()
                        : liveSourceRef.current?.toggleLinePrefix('quote'),
                  },
                  {
                    label: '代码块 (```)',
                    shortcut: formatShortcut(isMac, 'Mod+Alt+C'),
                    icon: <FileCode2 className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('codeBlock'))
                        : splitFormats.codeBlock,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleCodeBlock().run()
                        : liveSourceRef.current?.toggleCodeBlock('// 代码内容'),
                  },
                  {
                    label: '分割线 (---)',
                    shortcut: formatShortcut(isMac, 'Mod+Alt+H'),
                    icon: <Minus className="h-3.5 w-3.5" />,
                    active: false,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().setHorizontalRule().run()
                        : liveSourceRef.current?.insertBlock('---'),
                  },
                ].map((btn) => (
                  <FloatingTooltip key={btn.label} label={btn.label} shortcut={btn.shortcut} placement="bottom">
                    <button
                      type="button"
                      aria-label={btn.label}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={btn.onClick}
                      className={`inline-flex items-center justify-center rounded p-1.5 transition ${
                        btn.active ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10'
                      }`}
                    >
                      {btn.icon}
                    </button>
                  </FloatingTooltip>
                ))}

                <TableGridPickerPopover
                  tableState={activeTableState}
                  mode={mode === 'split' ? 'split' : 'wysiwyg'}
                  shortcut={formatShortcut(isMac, 'Mod+Alt+T')}
                  onInsertTable={handleInsertTableGrid}
                  onTableAction={handleTableAction}
                />

                <span className="mx-0.5 h-4 w-px bg-gray-200" aria-hidden="true" />

                <FloatingTooltip
                  label={uploadingImage ? '正在保存图片至 ./assets/…' : '插入图片（自动保存至 ./assets/）'}
                  shortcut={formatShortcut(isMac, 'Mod+Alt+I')}
                  placement="bottom"
                >
                  <label
                    aria-label="插入图片"
                    className={`inline-flex cursor-pointer items-center justify-center rounded p-1.5 transition ${
                      uploadingImage
                        ? 'text-blue-600 opacity-75'
                        : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10'
                    }`}
                  >
                    {uploadingImage ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
                      className="hidden"
                      disabled={uploadingImage}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void saveAndInsertLocalImage(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </FloatingTooltip>

                {workspaceDocs.length > 0 && (
                  <div ref={docLinkMenuWrapRef} className="relative inline-flex shrink-0">
                    <button
                      type="button"
                      data-wiki-doclink-trigger="true"
                      aria-label="插入笔记双链"
                      aria-haspopup="menu"
                      aria-expanded={docLinkMenuOpen}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setViewMenuOpen(false);
                        setHeadingMenuOpen(false);
                        setDocLinkMenuOpen((v) => !v);
                      }}
                      className={`inline-flex items-center gap-1 rounded border border-gray-200 bg-white px-2 py-1 text-[11px] text-gray-700 transition hover:bg-gray-50 ${
                        docLinkMenuOpen ? 'border-gray-400 bg-gray-50' : ''
                      }`}
                    >
                      <span>+ 笔记双链</span>
                      <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                    </button>
                    {docLinkMenuOpen && (
                      <div
                        role="menu"
                        aria-label="插入笔记双链"
                        className="absolute left-0 top-full z-40 mt-1.5 max-h-64 w-56 overflow-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg"
                      >
                        {workspaceDocs.filter((d) => d.path !== doc.filePath).length === 0 ? (
                          <div className="px-2.5 py-2 text-[11px] text-gray-400">暂无可链接的其他笔记</div>
                        ) : (
                          workspaceDocs
                            .filter((d) => d.path !== doc.filePath)
                            .map((d) => (
                              <button
                                key={d.path}
                                type="button"
                                role="menuitem"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  insertWikiLink(d.title);
                                  setDocLinkMenuOpen(false);
                                }}
                                className="flex w-full items-center truncate rounded-lg px-2.5 py-1.5 text-left text-[11px] text-gray-700 transition hover:bg-gray-100 hover:text-gray-900"
                                title={d.title}
                              >
                                <span className="truncate">{d.title}</span>
                              </button>
                            ))
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="ml-auto flex items-center gap-1">
                  <FloatingTooltip
                    label={showLineNumbers ? '隐藏行号' : '显示行号'}
                    shortcut={formatShortcut(isMac, 'Mod+Shift+L')}
                    placement="bottom"
                  >
                    <button
                      type="button"
                      data-wiki-line-numbers-button="true"
                      aria-pressed={showLineNumbers}
                      aria-label="行号显示"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={onToggleLineNumbers}
                      className={`inline-flex items-center justify-center rounded p-1.5 transition ${
                        showLineNumbers
                          ? 'bg-gray-900 text-white'
                          : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10'
                      }`}
                    >
                      <span className="inline-flex h-3.5 w-3.5 items-center justify-center">
                        <Hash className="h-3 w-3" strokeWidth={1.9} aria-hidden="true" />
                      </span>
                    </button>
                  </FloatingTooltip>
                  {mode === 'split' && (
                    <FloatingTooltip
                      label={previewCollapsed ? '展开右侧预览' : '折叠右侧预览'}
                      placement="bottom"
                    >
                      <button
                        type="button"
                        aria-pressed={previewCollapsed}
                        aria-label="折叠右侧预览"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setPreviewCollapsed((v) => !v)}
                        className={`inline-flex items-center justify-center rounded p-1.5 transition ${
                          previewCollapsed
                            ? 'bg-gray-900 text-white'
                            : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10'
                        }`}
                      >
                        {previewCollapsed ? (
                          <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </FloatingTooltip>
                  )}
                  <span className="mx-0.5 h-4 w-px bg-gray-200" role="separator" aria-orientation="vertical" />
                  {toolbarSaveButton}
                </div>
                </div>
                <TableContextualToolbar
                  tableState={activeTableState}
                  mode={mode === 'split' ? 'split' : 'wysiwyg'}
                  isMacPlatform={isMac}
                  onAction={handleTableAction}
                />
                </div>
              </div>
            )}

            {mode === 'preview' && (
              <div className="lj-wiki-toolbar-dock">
                <div className="lj-wiki-toolbar-card">
                  <div
                    role="toolbar"
                    aria-label="文档阅读工具栏"
                    data-wiki-format-toolbar="true"
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-gray-500"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {viewModeSwitcher}
                      <span className="hidden sm:inline">
                        只读预览模式 · 支持点击 [[双链]] 与本地相对链接直接跳转
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {toolbarSaveButton}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {formatPainter && mode !== 'preview' && (
              <div
                data-format-painter-banner="true"
                className="mx-2.5 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-[11px] text-blue-800"
              >
                <span className="inline-flex items-center gap-1.5">
                  <PaintRoller className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                  <span>
                    {formatPainter.mode === 'locked' ? '格式刷连续模式' : '格式刷已开启'}：
                    <strong>{formatPainter.summary}</strong>
                    <span className="ml-1.5 text-blue-600">
                      （{hasBlockFormat(formatPainter.snapshot) ? '选中文字或点击目标行即可套用' : '划选目标文字即可套用'}）
                    </span>
                  </span>
                </span>
                <button
                  type="button"
                  onClick={clearFormatPainter}
                  className="rounded border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
                >
                  退出 (Esc)
                </button>
              </div>
            )}

            {imageTip && (
              <div
                className={`mx-2.5 mt-2 rounded-lg border px-3 py-1.5 text-[11px] ${
                  imageTip.tone === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : imageTip.tone === 'info'
                      ? 'border-blue-200 bg-blue-50 text-blue-800'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {imageTip.text}
              </div>
            )}

            {imageError && (
              <div className="mx-2.5 mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
                {imageError}
              </div>
            )}

            {/* Editor Body (proportionally scaled via --crystal-zoom) */}
            <div
              className="flex min-w-0 flex-1 flex-col"
              style={{ '--crystal-zoom': editorZoom / 100 } as React.CSSProperties}
            >
              {mode === 'wysiwyg' && (
                <div className="lj-wysiwyg-shell lj-editor-pane-flat flex-1">
                  {showLineNumbers && (
                    <div
                      ref={wysiwygGutterRef}
                      aria-hidden="true"
                      style={{
                        minWidth: `${wysiwygDigitCount * 0.65 + 1.15}rem`,
                        fontSize: 'calc(0.72rem * var(--crystal-zoom, 1))',
                      }}
                      className="lj-editor-gutter relative"
                    >
                      {wysiwygMarkers.map((m) => (
                        <button
                          key={m.line}
                          type="button"
                          tabIndex={-1}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleWysiwygGutterClick(m.line)}
                          style={{
                            position: 'absolute',
                            left: 0,
                            right: 0,
                            top: `${m.top}px`,
                            height: `${m.height}px`,
                            lineHeight: `${m.height}px`,
                          }}
                          className={`lj-editor-gutter-btn items-center ${
                            activeWysiwygLine === m.line ? 'lj-editor-gutter-active' : ''
                          }`}
                        >
                          {m.line}
                        </button>
                      ))}
                    </div>
                  )}
                  <div
                    ref={editorContainerRef}
                    onMouseMove={handleEditorMouseMove}
                    onMouseLeave={handleEditorMouseLeave}
                    onContextMenu={handleWysiwygContextMenu}
                    className={`relative min-w-0 flex-1 py-3 pl-3 pr-7 pb-6 [&_.ProseMirror_img]:my-2 [&_.ProseMirror_img]:max-w-full [&_.ProseMirror_img]:rounded-lg [&_.ProseMirror_img]:border [&_.ProseMirror_img]:border-gray-200 ${
                      isFullscreen ? '[&_.ProseMirror]:min-h-[65vh]' : '[&_.ProseMirror]:min-h-[420px]'
                    } ${formatPainter ? 'lj-format-painter-active' : ''}`}
                  >
                    <EditorContent editor={editor} />
                    {!formatPainter && (
                      <TableEdgeQuickHandles
                        containerRef={editorContainerRef}
                        activeTableEl={activeWysiwygTableEl}
                        visible={Boolean(activeWysiwygTableEl)}
                        onAppendRow={handleAppendRowEdge}
                        onAppendCol={handleAppendColEdge}
                        onOpenMenu={(tableEl, anchor) => {
                          const firstCell = tableEl.querySelector('td, th');
                          if (firstCell instanceof HTMLTableCellElement && editor && !activeTableState.inTable) {
                            focusCellFromDomElement(editor, firstCell);
                            setToolbarTick((t) => t + 1);
                          }
                          setTableContextMenu({ x: anchor.x, y: anchor.y, tableEl });
                        }}
                        onKeepAlive={handleTableHandleKeepAlive}
                      />
                    )}
                  </div>
                </div>
              )}

              {mode === 'split' && (
                <div
                  className={`grid flex-1 grid-cols-1 items-stretch gap-0 ${
                    previewCollapsed ? '' : 'divide-y divide-gray-200 md:grid-cols-2 md:divide-x md:divide-y-0'
                  }`}
                >
                  <div className="lj-split-editor-shell lj-editor-pane-flat flex-col">
                    <LiveMarkdownSourceEditor
                      ref={liveSourceRef}
                      docKey={doc.tabId}
                      docFilePath={doc.filePath}
                      value={doc.content}
                      canEdit
                      showLineNumbers={showLineNumbers}
                      isFullscreen={isFullscreen}
                      editorZoom={editorZoom}
                      previewCollapsed={previewCollapsed}
                      isMacPlatform={isMac}
                      formatPainterActive={Boolean(formatPainter)}
                      onFormatPainterMouseUp={applyFormatPainterNow}
                      onChange={(nextMd) => onContentChangeRef.current(nextMd)}
                      onStatusChange={handleSplitStatusChange}
                      onTableContextMenu={(pos) => setTableContextMenu({ x: pos.x, y: pos.y })}
                      onNavigateLink={handleSplitNavigateLink}
                      onUploadImage={(file) => void saveAndInsertLocalImage(file)}
                      onTriggerImagePicker={() => imageInputRef.current?.click()}
                      onRequestSave={() => void (doc.filePath ? onSave() : onSaveAs())}
                    />
                  </div>
                  {!previewCollapsed && (
                    <div
                      ref={previewContainerRef}
                      onClick={handlePreviewClick}
                      className={`markdown-preview min-w-0 bg-white px-4 py-3 text-gray-800 [&_img]:my-2 [&_img]:max-w-full [&_img]:rounded-lg [&_img]:border [&_img]:border-gray-200 ${
                        isFullscreen ? 'min-h-[65vh]' : 'min-h-[420px]'
                      }`}
                      dangerouslySetInnerHTML={{ __html: previewHtml }}
                    />
                  )}
                </div>
              )}

              {mode === 'preview' && (
                <div
                  ref={previewContainerRef}
                  onClick={handlePreviewClick}
                  className={`markdown-preview min-w-0 flex-1 bg-white px-5 py-4 text-gray-800 [&_img]:my-2 [&_img]:max-w-full [&_img]:rounded-lg [&_img]:border [&_img]:border-gray-200 ${
                    isFullscreen ? 'min-h-[65vh]' : 'min-h-[420px]'
                  }`}
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              )}
            </div>
            {/* Lightweight transparent bottom corner indicators (char count left, zoom + status icon right) */}
            <div
              aria-label="文档状态"
              data-wiki-bottom-corners="true"
              className="lj-wiki-bottom-corners"
            >
              <span
                data-wiki-char-count="true"
                className="lj-wiki-corner-pill font-mono tabular-nums"
              >
                {stats.chars} 字
              </span>
              <div className="pointer-events-none flex items-center gap-0.5">
                {zoomControls}
                {saving ? (
                  <FloatingTooltip label="正在保存 Markdown 文档…" placement="top">
                    <span
                      role="img"
                      aria-label="正在保存"
                      data-wiki-sync-indicator="saving"
                      className="lj-wiki-corner-status text-blue-600 dark:text-blue-400"
                    >
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    </span>
                  </FloatingTooltip>
                ) : doc.isDirty ? (
                  <FloatingTooltip
                    label={
                      autoSaveEnabled && doc.filePath
                        ? `未保存（自动保存就绪，点击或按 ${saveShortcutLabel} 立即保存）`
                        : `有未保存修改（点击或按 ${saveShortcutLabel} 保存）`
                    }
                    placement="top"
                  >
                    <button
                      type="button"
                      aria-label="有未保存修改，点击立即保存"
                      data-wiki-sync-indicator="pending"
                      onClick={() => void (doc.filePath ? onSave() : onSaveAs())}
                      className="lj-wiki-corner-status text-amber-600 dark:text-amber-400"
                    >
                      <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </FloatingTooltip>
                ) : (
                  <FloatingTooltip label={saveStatusText || '已保存至本地磁盘'} placement="top">
                    <span
                      role="img"
                      aria-label={saveStatusText || '已保存至本地磁盘'}
                      data-wiki-sync-indicator="synced"
                      className="lj-wiki-corner-status text-emerald-600 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </FloatingTooltip>
                )}
              </div>
            </div>
            <TableContextMenu
              open={Boolean(tableContextMenu && mode !== 'preview' && activeTableState.inTable)}
              position={tableContextMenu ? { x: tableContextMenu.x, y: tableContextMenu.y } : null}
              tableState={activeTableState}
              mode={mode === 'split' ? 'split' : 'wysiwyg'}
              isMacPlatform={isMac}
              onAction={handleTableAction}
              onClose={() => setTableContextMenu(null)}
            />
          </div>
        </div>
      </div>

      {/* Collapsible Right Inspector (Links & Local File Info) */}
      {inspectorOpen && !isFullscreen && (
        <>
          <ResizeHandle
            label="拖拽调整右侧栏宽度"
            onResizeStateChange={onResizeStateChange}
            onResizeDelta={onResizeInspector}
          />
          <aside
            aria-label="文档关联与文件信息"
            style={{ width: `${inspectorWidth}px` }}
            className={`lj-wiki-panel ${resizingPanel ? 'lj-wiki-panel-resizing' : ''} shrink-0 self-stretch overflow-y-auto overscroll-contain border-l border-gray-200 bg-white`}
          >
            <div className="divide-y divide-gray-200">
          <section className="px-3 py-2.5">
            <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-gray-800">
              <Link2 className="h-3.5 w-3.5 text-gray-700" /> 本文引用 ({forwardLinks.length})
            </h4>
            <div className="space-y-1.5">
              {forwardLinks.map((f) => (
                <button
                  key={`${f.kind}:${f.target}`}
                  type="button"
                  onClick={() => onSelectWikiLink(f.target)}
                  className="flex w-full items-center justify-between rounded-md bg-gray-50 px-2.5 py-1.5 text-left text-xs text-gray-700 hover:bg-gray-100"
                >
                  <span className="truncate font-medium text-gray-800">{f.label}</span>
                  <span className="ml-2 shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] text-gray-400">
                    {f.kind === 'wiki' ? '双链' : '相对文件'}
                  </span>
                </button>
              ))}
              {forwardLinks.length === 0 && <p className="text-xs text-gray-400">文中暂无 [[双链]] 或相对链接</p>}
            </div>
          </section>

          <section className="px-3 py-2.5">
            <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-gray-800">
              <Link2 className="h-3.5 w-3.5 text-gray-500" /> 反向链接 ({backlinks.length})
            </h4>
            <div className="space-y-1.5">
              {backlinks.map((b) => (
                <button
                  key={b.sourcePath}
                  type="button"
                  onClick={() => onSelectWikiLink(b.sourcePath)}
                  className="block w-full rounded-md bg-gray-50 px-2.5 py-1.5 text-left text-xs text-gray-700 hover:bg-gray-100"
                >
                  <div className="truncate font-medium text-gray-900">{b.sourceTitle}</div>
                  {b.excerpt && <div className="mt-0.5 truncate text-[10px] text-gray-400">{b.excerpt}</div>}
                </button>
              ))}
              {backlinks.length === 0 && (
                <p className="text-xs text-gray-400">
                  {workspaceRoot ? '工作区内暂无其他笔记引用此文件' : '打开文件夹工作区后可扫描反向链接'}
                </p>
              )}
            </div>
          </section>

          <section className="px-3 py-2.5">
            <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-gray-800">
              <Info className="h-3.5 w-3.5 text-gray-500" /> 文件属性
            </h4>
            <dl className="space-y-1.5 text-[11px]">
              <div className="flex justify-between gap-2">
                <dt className="text-gray-400">词数 / 字符</dt>
                <dd className="font-mono text-gray-700">{stats.words} / {stats.chars}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-gray-400">行数</dt>
                <dd className="font-mono text-gray-700">{stats.lines}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-gray-400">文件大小</dt>
                <dd className="font-mono text-gray-700">{doc.filePath ? formatFileSize(doc.size) : '-'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-gray-400">修改时间</dt>
                <dd className="font-mono text-gray-700">{doc.mtimeMs ? formatDateTime(doc.mtimeMs) : '-'}</dd>
              </div>
            </dl>
            {doc.filePath && (
              <div className="mt-2.5 space-y-1.5 border-t border-gray-100 pt-2">
                <div className="break-all font-mono text-[10px] text-gray-400">{doc.filePath}</div>
                <button
                  type="button"
                  onClick={() => onRevealInFolder(doc.filePath!)}
                  className="w-full rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-100"
                >
                  在访达 / 文件管理器中显示
                </button>
              </div>
            )}
          </section>
            </div>
        </aside>
        </>
      )}

      <p role="status" aria-live="polite" className="sr-only">
        {srSaveAnnouncement}
      </p>

      {saveToast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={saveToastElRef}
            key={saveToast.id}
            role="region"
            aria-label="文档保存提示"
            data-wiki-save-toast="true"
            data-tone={saveToast.tone}
            {...(supportsNativePopover ? ({ popover: 'manual' } as Record<string, string>) : {})}
            onMouseEnter={() => {
              saveToastPinnedRef.current = true;
              clearSaveToastTimer();
            }}
            onMouseLeave={() => {
              saveToastPinnedRef.current = false;
              if (saveToast.tone !== 'saving') {
                scheduleSaveToastDismiss(1200);
              }
            }}
            onFocus={() => {
              saveToastPinnedRef.current = true;
              clearSaveToastTimer();
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                saveToastPinnedRef.current = false;
                if (saveToast.tone !== 'saving') {
                  scheduleSaveToastDismiss(1200);
                }
              }
            }}
            className="lj-save-toast"
          >
            {saveToast.tone === 'saving' ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-600 dark:text-blue-400" aria-hidden="true" />
            ) : saveToast.tone === 'success' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : saveToast.tone === 'warning' ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            )}
            <span className="min-w-0 font-medium">{saveToast.title}</span>
            {saveToast.detail && (
              <span className="shrink-0 font-mono text-[11px] tabular-nums opacity-70">
                {saveToast.detail}
              </span>
            )}
            <button
              type="button"
              onClick={dismissSaveToast}
              aria-label="关闭保存提示"
              className="ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full opacity-55 transition hover:bg-black/5 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 dark:hover:bg-white/10"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>,
          document.body
        )}
    </div>
  );
});

MarkdownEditor.displayName = 'MarkdownEditor';
