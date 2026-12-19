import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, Extension, useEditor } from '@tiptap/react';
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
  Maximize2,
  Minimize2,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Quote,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BacklinkItem, EditorViewMode, LocalDoc, LocalFolder } from '../../../shared/types.js';
import {
  buildOutlineTree,
  detectActiveFoldLevel,
  getCollapsedKeysForMaxLevel,
  type OutlineHeadingItem,
  type OutlineTreeNode,
} from '../utils/outlineTree.js';
import {
  countMarkdownStats,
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
import { formatShortcut, type MarkdownShortcutAction } from '../utils/shortcuts.js';
import {
  detectSourceFormatState,
  insertBlockText,
  setLineHeading,
  toggleInlineWrap,
  toggleLinePrefix,
  type SourceLinkMatch,
} from '../utils/markdownSource.js';
import { FloatingTooltip } from './FloatingTooltip.js';
import {
  MarkdownSourceEditor,
  type MarkdownSourceEditorHandle,
  type SourceLineMetric,
  type SourceSelectionInfo,
} from './MarkdownSourceEditor.js';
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

export interface MarkdownEditorHandle {
  undo: () => void;
  redo: () => void;
  jumpToLine: (lineNumber: number) => void;
  jumpToHeadingIndex: (headingIndex: number) => void;
}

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
      'Mod-Alt-t': () => this.editor.commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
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
  const [previewCollapsed, setPreviewCollapsed] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageTip, setImageTip] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const [wysiwygHeadings, setWysiwygHeadings] = useState<OutlineHeadingItem[]>([]);
  const [collapsedOutlineKeys, setCollapsedOutlineKeys] = useState<Set<string>>(() => new Set());
  const [activeOutlineIndex, setActiveOutlineIndex] = useState<number | null>(null);
  const [toolbarTick, setToolbarTick] = useState(0);

  const editorScrollRef = useRef<HTMLDivElement>(null);
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const wysiwygGutterRef = useRef<HTMLDivElement>(null);
  const sourceEditorRef = useRef<MarkdownSourceEditorHandle>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const exportWrapRef = useRef<HTMLDivElement>(null);
  const onAdjustZoomByWheelRef = useRef(onAdjustZoomByWheel);
  onAdjustZoomByWheelRef.current = onAdjustZoomByWheel;

  const [splitLineMetrics, setSplitLineMetrics] = useState<SourceLineMetric[]>([]);
  const [splitSelection, setSplitSelection] = useState<SourceSelectionInfo>({
    start: 0,
    end: 0,
    lineIndex: 0,
    col: 1,
  });
  const [splitHistoryState, setSplitHistoryState] = useState({ canUndo: false, canRedo: false });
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
    <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-gray-200 bg-white px-1 py-0.5 text-[11px]">
      <FloatingTooltip label="缩小预览" shortcut={formatShortcut(isMac, 'Mod+-')} placement="top">
        <button
          type="button"
          disabled={editorZoom <= MIN_EDITOR_ZOOM}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSetZoom(stepZoom(editorZoom, 'out'))}
          aria-label="缩小预览"
          className="rounded p-1 text-gray-600 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-35 disabled:hover:bg-transparent"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
      </FloatingTooltip>
      <FloatingTooltip label="预览缩放比例（支持 Ctrl/Cmd+滚轮 或双指捏合）" placement="top">
        <select
          aria-label="预览缩放比例"
          value={editorZoom}
          onChange={(e) => onSetZoom(Number(e.target.value))}
          className="cursor-pointer rounded bg-transparent px-1 py-0.5 font-mono text-[11px] font-medium text-gray-700 focus:outline-none"
        >
          {zoomOptions.map((pct) => (
            <option key={pct} value={pct}>
              {pct}%
            </option>
          ))}
        </select>
      </FloatingTooltip>
      <FloatingTooltip label="放大预览" shortcut={formatShortcut(isMac, 'Mod+=')} placement="top">
        <button
          type="button"
          disabled={editorZoom >= MAX_EDITOR_ZOOM}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSetZoom(stepZoom(editorZoom, 'in'))}
          aria-label="放大预览"
          className="rounded p-1 text-gray-600 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-35 disabled:hover:bg-transparent"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
      </FloatingTooltip>
      {editorZoom !== DEFAULT_EDITOR_ZOOM && (
        <FloatingTooltip label="重置为 100%" shortcut={formatShortcut(isMac, 'Mod+0')} placement="top">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSetZoom(DEFAULT_EDITOR_ZOOM)}
            aria-label="重置缩放为 100%"
            className="ml-0.5 rounded p-1 text-gray-600 hover:bg-gray-100 hover:text-gray-900"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </FloatingTooltip>
      )}
    </div>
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
    setSplitSelection({ start: 0, end: 0, lineIndex: 0, col: 1 });
    setSplitHistoryState({ canUndo: false, canRedo: false });
    setSplitLineMetrics([]);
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
        TableHeader,
        TableCell,
        CrystalCustomShortcuts,
      ],
      editorProps: {
        handleClick: (_view, _pos, event) => {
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
      setImageTip(
        saved.deduplicated
          ? `命中本地图库去重，已复用 ${saved.relativePath}`
          : `已保存图片至 ${saved.relativePath}`
      );
      setTimeout(() => setImageTip(null), 4000);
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
      insertAtTextareaCursor(`\n${mdToken}\n`);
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
      sourceEditorRef.current?.undo();
    }
  }, [mode, editor]);

  const handleRedo = useCallback(() => {
    if (mode === 'wysiwyg' && editor && !editor.isDestroyed) {
      editor.chain().focus().redo().run();
      return;
    }
    if (mode === 'split') {
      sourceEditorRef.current?.redo();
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

  function insertAtTextareaCursor(text: string) {
    const src = sourceEditorRef.current;
    if (!src) {
      onContentChange(`${doc.content}${doc.content.endsWith('\n') || !doc.content ? '' : '\n'}${text}`);
      return;
    }
    const { start, end } = src.getSelectionOffsets();
    const content = latestContentRef.current;
    const nextValue = content.slice(0, start) + text + content.slice(end);
    const pos = start + text.length;
    src.replaceContent(nextValue, pos, pos);
  }

  function applyMarkdownFormat(opts: {
    prefix?: string;
    suffix?: string;
    lineKind?: 'bullet' | 'ordered' | 'task' | 'quote';
    blockText?: string;
    placeholder?: string;
  }) {
    const src = sourceEditorRef.current;
    if (!src) return;
    const content = latestContentRef.current;
    const { start, end } = src.getSelectionOffsets();

    if (opts.blockText) {
      const edit = insertBlockText(content, start, end, opts.blockText);
      src.replaceContent(edit.content, edit.start, edit.end);
      return;
    }
    if (opts.lineKind) {
      const edit = toggleLinePrefix(content, start, end, opts.lineKind);
      src.replaceContent(edit.content, edit.start, edit.end);
      return;
    }
    const edit = toggleInlineWrap(
      content,
      start,
      end,
      opts.prefix ?? '',
      opts.suffix ?? '',
      opts.placeholder ?? '文本'
    );
    src.replaceContent(edit.content, edit.start, edit.end);
  }

  function handleSourceShortcutAction(action: MarkdownShortcutAction) {
    switch (action.type) {
      case 'bold':
        applyMarkdownFormat({ prefix: '**', suffix: '**', placeholder: '加粗文本' });
        break;
      case 'italic':
        applyMarkdownFormat({ prefix: '*', suffix: '*', placeholder: '斜体文本' });
        break;
      case 'strike':
        applyMarkdownFormat({ prefix: '~~', suffix: '~~', placeholder: '删除文本' });
        break;
      case 'highlight':
        applyMarkdownFormat({ prefix: '==', suffix: '==', placeholder: '高亮内容' });
        break;
      case 'code':
        applyMarkdownFormat({ prefix: '`', suffix: '`', placeholder: 'code' });
        break;
      case 'bulletList':
        applyMarkdownFormat({ lineKind: 'bullet' });
        break;
      case 'orderedList':
        applyMarkdownFormat({ lineKind: 'ordered' });
        break;
      case 'taskList':
        applyMarkdownFormat({ lineKind: 'task' });
        break;
      case 'blockquote':
        applyMarkdownFormat({ lineKind: 'quote' });
        break;
      case 'codeBlock':
        applyMarkdownFormat({ prefix: '```\n', suffix: '\n```', placeholder: '// 代码内容' });
        break;
      case 'table':
        applyMarkdownFormat({
          blockText: '| 列1 | 列2 | 列3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |',
        });
        break;
      case 'hr':
        applyMarkdownFormat({ blockText: '---' });
        break;
      case 'image':
        imageInputRef.current?.click();
        break;
      case 'heading':
        handleHeadingSelect(action.level === 0 ? 'p' : `h${action.level}`, true);
        break;
    }
  }

  function handleSourceOpenLink(link: SourceLinkMatch) {
    if (link.kind === 'url') {
      void window.crystalAPI.openExternal(link.target);
    } else {
      onSelectWikiLink(link.target);
    }
  }

  function insertWikiLink(targetTitle: string) {
    if (!targetTitle) return;
    const token = `[[${targetTitle}]]`;
    if (mode === 'split') {
      insertAtTextareaCursor(` ${token} `);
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
    const src = sourceEditorRef.current;
    if (src && item.lineIndex !== undefined && item.charOffset !== undefined) {
      src.setSelectionOffsets(item.charOffset, item.charOffset, false);
      src.scrollToLine(item.lineIndex, true);
    }
    if (!previewCollapsed) {
      scrollPreviewContainerToHeading(previewContainerRef.current, item.index);
    }
  }

  const splitLines = useMemo(() => doc.content.split('\n'), [doc.content]);
  const splitDigitCount = Math.max(2, String(splitLines.length).length);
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

  function handleSplitGutterClick(lineIdx: number) {
    const src = sourceEditorRef.current;
    if (!src) return;
    const lines = latestContentRef.current.split('\n');
    let offset = 0;
    for (let i = 0; i < Math.min(lineIdx, lines.length); i++) {
      offset += lines[i].length + 1;
    }
    src.setSelectionOffsets(offset, offset, false);
  }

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
        const src = sourceEditorRef.current;
        const lines = latestContentRef.current.split('\n');
        const idx = Math.max(0, Math.min(lines.length - 1, targetLine - 1));
        let offset = 0;
        for (let i = 0; i < idx; i++) {
          offset += lines[i].length + 1;
        }
        if (src) {
          src.setSelectionOffsets(offset, offset, false);
          src.scrollToLine(idx, true);
        }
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

  useImperativeHandle(
    ref,
    () => ({
      undo: handleUndo,
      redo: handleRedo,
      jumpToLine,
      jumpToHeadingIndex,
    }),
    [handleUndo, handleRedo, jumpToLine, jumpToHeadingIndex]
  );

  const splitFormatState = useMemo(
    () =>
      mode === 'split'
        ? detectSourceFormatState(doc.content, splitSelection.start, splitSelection.end)
        : null,
    [mode, doc.content, splitSelection.start, splitSelection.end]
  );

  const currentHeadingValue = useMemo(() => {
    if (mode === 'split') {
      return splitFormatState?.heading ?? 'p';
    }
    if (mode !== 'wysiwyg' || !editor) return 'p';
    for (const lvl of [1, 2, 3, 4, 5, 6] as const) {
      if (editor.isActive('heading', { level: lvl })) return `h${lvl}`;
    }
    return 'p';
  }, [mode, editor, editor?.state.selection, splitFormatState]);

  function handleHeadingSelect(val: string, toggleIfSame = false) {
    if (mode === 'split') {
      const src = sourceEditorRef.current;
      if (!src) return;
      const { start, end } = src.getSelectionOffsets();
      const lvl = val === 'p' ? 0 : (Number(val.replace('h', '')) as 1 | 2 | 3 | 4 | 5 | 6) || 1;
      const edit = setLineHeading(latestContentRef.current, start, end, lvl, toggleIfSame);
      src.replaceContent(edit.content, edit.start, edit.end);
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
      className={`lj-wiki-panel ${resizingPanel ? 'lj-wiki-panel-resizing' : ''} relative z-10 flex shrink-0 flex-col rounded-xl border bg-white hover:z-30 focus-within:z-30 lg:self-start ${
        isFullscreen ? 'lg:max-h-[calc(100vh-2.5rem)]' : 'lg:max-h-full'
      } ${
        outlineOpen
          ? 'border-gray-200 p-3'
          : 'w-11 border-gray-200/90 p-1.5 shadow-2xs lg:w-11'
      } ${outlineCollapsingToDock ? 'lj-outline-tucking' : ''}`}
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
            className={`flex min-h-0 w-full min-w-0 flex-1 flex-col pt-2.5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              outlineOpen ? 'translate-x-0' : '-translate-x-2'
            }`}
          >
            <div className="mb-2 border-t border-gray-100" />
            {outlineTree.collapsibleKeys.length > 0 && (
              <div className="mb-2 flex shrink-0 flex-wrap items-center gap-1 border-b border-gray-100 px-0.5 pb-2 text-[10px]">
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
    </aside>
  );

  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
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
            ? 'fixed inset-0 z-40 overflow-y-auto bg-[#FAFAFA] px-6 py-5'
            : 'min-w-0 flex-1 overflow-y-auto rounded-xl border border-gray-200 bg-white p-4'
        }
      >
        <div className={isFullscreen ? 'mx-auto flex w-full max-w-6xl gap-4 items-start' : ''}>
          {isFullscreen && outlineSidebar}

          <div
            className={
              isFullscreen
                ? 'min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-6 py-5 shadow-sm'
                : 'space-y-3'
            }
          >
            {/* Path Breadcrumb & File Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                <Folder className="h-3.5 w-3.5 shrink-0 text-gray-500" />
                {workspaceRoot ? (
                  <>
                    <span className="font-medium text-gray-700">{workspaceRoot.split(/[\\/]/).pop()}</span>
                    {breadcrumbSegments.map((seg, i) => (
                      <React.Fragment key={`${seg}-${i}`}>
                        <ChevronRight className="h-3 w-3 shrink-0 text-gray-400" />
                        <span className="truncate font-medium text-gray-700">{seg}</span>
                      </React.Fragment>
                    ))}
                    {currentDocFolderPath && folderMap.has(currentDocFolderPath) ? null : null}
                  </>
                ) : (
                  <>
                    <span className="truncate font-mono text-[11px] text-gray-500" title={doc.filePath || '未保存草稿'}>
                      {doc.filePath || '未命名草稿（尚未保存到磁盘）'}
                    </span>
                    {doc.filePath && (
                      <button
                        type="button"
                        onClick={() => onOpenContainingWorkspace(doc.filePath!)}
                        className="ml-1 inline-flex items-center gap-1 rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10px] font-medium text-gray-700 hover:bg-gray-100"
                      >
                        <FolderOpen className="h-3 w-3 text-gray-500" /> 作为工作区打开目录
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {mode === 'split' && (
                  <span className="text-[11px] text-gray-400 tabular-nums">
                    行 {splitSelection.lineIndex + 1}, 列 {splitSelection.col}
                  </span>
                )}
                <span className="text-[11px] text-gray-400 tabular-nums">
                  {stats.words} 词 · {stats.chars} 字
                </span>
                {doc.isDirty ? (
                  <span className="text-[11px] text-zinc-500">
                    {autoSaveEnabled && doc.filePath ? '未保存（自动保存就绪）' : '未保存'}
                  </span>
                ) : saveStatusText ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-zinc-600">
                    <CheckCircle2 className="h-3 w-3 text-zinc-500" /> {saveStatusText}
                  </span>
                ) : null}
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

            {/* Title & Mode / Action Row */}
            <div className="space-y-2 border-b border-gray-100 pb-3">
              <input
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                onBlur={() => {
                  const trimmed = titleInput.trim();
                  if (doc.filePath && trimmed && trimmed !== doc.title) {
                    void onRenameFile(doc.filePath, trimmed);
                  } else if (!trimmed) {
                    setTitleInput(doc.title);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    setTitleInput(doc.title);
                    e.currentTarget.blur();
                  }
                }}
                placeholder="输入文件名..."
                title={doc.filePath ? '修改后失焦或按回车重命名本地 .md 文件' : '保存时将作为默认文件名'}
                className="w-full bg-transparent text-lg font-bold text-gray-900 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Three Display Modes: Split / WYSIWYG / Preview */}
                <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-[11px] font-medium">
                  <FloatingTooltip label="所见即所得" shortcut={formatShortcut(isMac, 'Mod+1')} placement="top">
                    <button
                      type="button"
                      onClick={() => handleModeSwitch('wysiwyg')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                        mode === 'wysiwyg' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      <Pencil className="h-3 w-3" /> 所见即所得
                    </button>
                  </FloatingTooltip>
                  <FloatingTooltip label="分屏源码" shortcut={formatShortcut(isMac, 'Mod+2')} placement="top">
                    <button
                      type="button"
                      onClick={() => handleModeSwitch('split')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                        mode === 'split' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      <Columns2 className="h-3 w-3" /> 分屏源码
                    </button>
                  </FloatingTooltip>
                  <FloatingTooltip label="阅读预览" shortcut={formatShortcut(isMac, 'Mod+3')} placement="top">
                    <button
                      type="button"
                      onClick={() => handleModeSwitch('preview')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                        mode === 'preview' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      <Eye className="h-3 w-3" /> 阅读预览
                    </button>
                  </FloatingTooltip>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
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
                    placement="top"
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

                  <FloatingTooltip
                    label="保存当前笔记"
                    shortcut={formatShortcut(isMac, 'Mod+S')}
                    placement="top"
                  >
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void (doc.filePath ? onSave() : onSaveAs())}
                      aria-label="保存"
                      className="inline-flex items-center gap-1 rounded-md bg-gray-900 px-3 py-1 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" /> {saving ? '保存中...' : doc.filePath ? '保存' : '保存文件'}
                    </button>
                  </FloatingTooltip>

                  {doc.filePath && (
                    <FloatingTooltip label="移入系统废纸篓" placement="top">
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
            </div>

            {/* Sticky Commercial-grade Formatting Toolbar */}
            {mode !== 'preview' && (
              <div
                data-wiki-format-toolbar="true"
                className={`lj-editor-sticky-toolbar ${
                  isFullscreen ? 'lj-editor-sticky-toolbar-fullscreen' : ''
                } flex flex-wrap items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-xs shadow-sm`}
              >
                <FloatingTooltip label="撤销" shortcut={formatShortcut(isMac, 'Mod+Z')} placement="top">
                  <button
                    type="button"
                    disabled={!canUndo}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleUndo}
                    aria-label="撤销"
                    className="rounded p-1.5 text-gray-600 transition hover:bg-white hover:text-gray-900 disabled:opacity-35 disabled:hover:bg-transparent"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                </FloatingTooltip>
                <FloatingTooltip label="重做" shortcut={formatShortcut(isMac, 'Mod+Shift+Z')} placement="top">
                  <button
                    type="button"
                    disabled={!canRedo}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleRedo}
                    aria-label="重做"
                    className="rounded p-1.5 text-gray-600 transition hover:bg-white hover:text-gray-900 disabled:opacity-35 disabled:hover:bg-transparent"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                </FloatingTooltip>

                <span className="mx-0.5 h-4 w-px bg-gray-200" aria-hidden="true" />

                <FloatingTooltip label="标题级别（正文 / H1–H6）" shortcut={formatShortcut(isMac, 'Mod+Alt+1..6')} placement="top">
                  <select
                    aria-label="标题级别"
                    value={currentHeadingValue}
                    onChange={(e) => handleHeadingSelect(e.target.value)}
                    className="rounded border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 focus:border-gray-900 focus:outline-none"
                  >
                    <option value="p">正文</option>
                    <option value="h1">H1 一级标题</option>
                    <option value="h2">H2 二级标题</option>
                    <option value="h3">H3 三级标题</option>
                    <option value="h4">H4 四级标题</option>
                    <option value="h5">H5 五级标题</option>
                    <option value="h6">H6 六级标题</option>
                  </select>
                </FloatingTooltip>

                <span className="mx-0.5 h-4 w-px bg-gray-200" aria-hidden="true" />

                {[
                  {
                    label: '加粗 (**文本**)',
                    shortcut: formatShortcut(isMac, 'Mod+B'),
                    icon: <Bold className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('bold'))
                        : Boolean(splitFormatState?.bold),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleBold().run()
                        : applyMarkdownFormat({ prefix: '**', suffix: '**', placeholder: '加粗文本' }),
                  },
                  {
                    label: '斜体 (*文本*)',
                    shortcut: formatShortcut(isMac, 'Mod+I'),
                    icon: <Italic className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('italic'))
                        : Boolean(splitFormatState?.italic),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleItalic().run()
                        : applyMarkdownFormat({ prefix: '*', suffix: '*', placeholder: '斜体文本' }),
                  },
                  {
                    label: '删除线 (~~文本~~)',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+X'),
                    icon: <Strikethrough className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('strike'))
                        : Boolean(splitFormatState?.strike),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleStrike().run()
                        : applyMarkdownFormat({ prefix: '~~', suffix: '~~', placeholder: '删除文本' }),
                  },
                  {
                    label: '高亮显示 (==文本==)',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+H'),
                    icon: <Highlighter className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('highlight'))
                        : Boolean(splitFormatState?.highlight),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleHighlight().run()
                        : applyMarkdownFormat({ prefix: '==', suffix: '==', placeholder: '高亮内容' }),
                  },
                  {
                    label: '行内代码 (`code`)',
                    shortcut: formatShortcut(isMac, 'Mod+E'),
                    icon: <Code className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('code'))
                        : Boolean(splitFormatState?.code),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleCode().run()
                        : applyMarkdownFormat({ prefix: '`', suffix: '`', placeholder: 'code' }),
                  },
                ].map((btn) => (
                  <FloatingTooltip key={btn.label} label={btn.label} shortcut={btn.shortcut} placement="top">
                    <button
                      type="button"
                      aria-label={btn.label}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={btn.onClick}
                      className={`inline-flex items-center justify-center rounded p-1.5 transition ${
                        btn.active ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-white hover:text-gray-900'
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
                        : Boolean(splitFormatState?.bulletList),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleBulletList().run()
                        : applyMarkdownFormat({ lineKind: 'bullet' }),
                  },
                  {
                    label: '有序列表 (1. )',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+7'),
                    icon: <ListOrdered className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('orderedList'))
                        : Boolean(splitFormatState?.orderedList),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleOrderedList().run()
                        : applyMarkdownFormat({ lineKind: 'ordered' }),
                  },
                  {
                    label: '待办列表 (- [ ] )',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+9'),
                    icon: <ListTodo className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('taskList'))
                        : Boolean(splitFormatState?.taskList),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleTaskList().run()
                        : applyMarkdownFormat({ lineKind: 'task' }),
                  },
                  {
                    label: '引用块 (> )',
                    shortcut: formatShortcut(isMac, 'Mod+Shift+B'),
                    icon: <Quote className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('blockquote'))
                        : Boolean(splitFormatState?.blockquote),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleBlockquote().run()
                        : applyMarkdownFormat({ lineKind: 'quote' }),
                  },
                  {
                    label: '代码块 (```)',
                    shortcut: formatShortcut(isMac, 'Mod+Alt+C'),
                    icon: <FileCode2 className="h-3.5 w-3.5" />,
                    active:
                      mode === 'wysiwyg'
                        ? Boolean(editor?.isActive('codeBlock'))
                        : Boolean(splitFormatState?.codeBlock),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().toggleCodeBlock().run()
                        : applyMarkdownFormat({ prefix: '```\n', suffix: '\n```', placeholder: '// 代码内容' }),
                  },
                  {
                    label: '插入表格',
                    shortcut: formatShortcut(isMac, 'Mod+Alt+T'),
                    icon: <TableIcon className="h-3.5 w-3.5" />,
                    active: mode === 'wysiwyg' && Boolean(editor?.isActive('table')),
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
                        : applyMarkdownFormat({
                            blockText: '| 列1 | 列2 | 列3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |',
                          }),
                  },
                  {
                    label: '分割线 (---)',
                    shortcut: formatShortcut(isMac, 'Mod+Alt+H'),
                    icon: <Minus className="h-3.5 w-3.5" />,
                    active: false,
                    onClick: () =>
                      mode === 'wysiwyg'
                        ? editor?.chain().focus().setHorizontalRule().run()
                        : applyMarkdownFormat({ blockText: '---' }),
                  },
                ].map((btn) => (
                  <FloatingTooltip key={btn.label} label={btn.label} shortcut={btn.shortcut} placement="top">
                    <button
                      type="button"
                      aria-label={btn.label}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={btn.onClick}
                      className={`inline-flex items-center justify-center rounded p-1.5 transition ${
                        btn.active ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-white hover:text-gray-900'
                      }`}
                    >
                      {btn.icon}
                    </button>
                  </FloatingTooltip>
                ))}

                <span className="mx-0.5 h-4 w-px bg-gray-200" aria-hidden="true" />

                <FloatingTooltip
                  label="插入图片（自动保存至 ./assets/）"
                  shortcut={formatShortcut(isMac, 'Mod+Alt+I')}
                  placement="top"
                >
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-100">
                    <ImagePlus className="h-3.5 w-3.5 text-gray-600" />
                    <span>{uploadingImage ? '保存中...' : '图片'}</span>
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
                  <select
                    aria-label="插入笔记双链"
                    defaultValue=""
                    onChange={(e) => {
                      const targetTitle = e.target.value;
                      if (targetTitle) insertWikiLink(targetTitle);
                      e.target.value = '';
                    }}
                    className="max-w-40 rounded border border-gray-200 bg-white px-2 py-1 text-[11px] text-gray-700"
                  >
                    <option value="">+ 笔记双链...</option>
                    {workspaceDocs
                      .filter((d) => d.path !== doc.filePath)
                      .map((d) => (
                        <option key={d.path} value={d.title}>
                          {d.title}
                        </option>
                      ))}
                  </select>
                )}

                <div className="ml-auto flex items-center gap-1.5">
                  <FloatingTooltip
                    label={showLineNumbers ? '隐藏行号' : '显示行号'}
                    shortcut={formatShortcut(isMac, 'Mod+Shift+L')}
                    placement="top"
                  >
                    <button
                      type="button"
                      aria-pressed={showLineNumbers}
                      aria-label={showLineNumbers ? '隐藏行号' : '显示行号'}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={onToggleLineNumbers}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition ${
                        showLineNumbers
                          ? 'border-blue-200 bg-blue-50 text-blue-700'
                          : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                      }`}
                    >
                      <Hash className="h-3.5 w-3.5" />
                      <span>行号</span>
                    </button>
                  </FloatingTooltip>
                  {mode === 'split' && (
                    <button
                      type="button"
                      onClick={() => setPreviewCollapsed((v) => !v)}
                      title={previewCollapsed ? '展开右侧预览' : '折叠右侧预览'}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                        previewCollapsed
                          ? 'border-gray-200 bg-white text-gray-700 hover:bg-gray-100'
                          : 'border-blue-200 bg-blue-50 text-blue-700'
                      }`}
                    >
                      {previewCollapsed ? <PanelRightOpen className="h-3.5 w-3.5" /> : <PanelRightClose className="h-3.5 w-3.5" />}
                      <span>{previewCollapsed ? '展开预览' : '折叠预览'}</span>
                    </button>
                  )}
                  {zoomControls}
                </div>
              </div>
            )}

            {mode === 'preview' && (
              <div
                data-wiki-format-toolbar="true"
                className={`lj-editor-sticky-toolbar ${
                  isFullscreen ? 'lj-editor-sticky-toolbar-fullscreen' : ''
                } flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-[11px] text-gray-500 shadow-sm`}
              >
                <span>只读预览模式 · 支持点击 [[双链]] 与本地相对链接直接跳转</span>
                {zoomControls}
              </div>
            )}

            {imageTip && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] text-emerald-800">
                {imageTip}
              </div>
            )}

            {imageError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
                {imageError}
              </div>
            )}

            {/* Editor Body (proportionally scaled via --crystal-zoom) */}
            <div style={{ '--crystal-zoom': editorZoom / 100 } as React.CSSProperties}>
              {mode === 'wysiwyg' && (
                <div className="lj-wysiwyg-shell">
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
                    className={`min-w-0 flex-1 p-4 [&_.ProseMirror_img]:my-2 [&_.ProseMirror_img]:max-w-full [&_.ProseMirror_img]:rounded-lg [&_.ProseMirror_img]:border [&_.ProseMirror_img]:border-gray-200 ${
                      isFullscreen ? '[&_.ProseMirror]:min-h-[65vh]' : '[&_.ProseMirror]:min-h-[420px]'
                    }`}
                  >
                    <EditorContent editor={editor} />
                  </div>
                </div>
              )}

              {mode === 'split' && (
                <div className={`grid grid-cols-1 items-start gap-3 ${previewCollapsed ? '' : 'md:grid-cols-2'}`}>
                  <div className="lj-split-editor-shell relative">
                    {showLineNumbers && (
                      <div
                        aria-hidden="true"
                        style={{
                          minWidth: `${splitDigitCount * 0.65 + 1.15}rem`,
                          fontSize: 'calc(0.72rem * var(--crystal-zoom, 1))',
                        }}
                        className="lj-editor-gutter relative"
                      >
                        {splitLines.map((_, idx) => {
                          const metric = splitLineMetrics[idx];
                          const isActive = splitSelection.lineIndex === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              tabIndex={-1}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => handleSplitGutterClick(idx)}
                              style={
                                metric
                                  ? {
                                      position: 'absolute',
                                      left: 0,
                                      right: 0,
                                      top: `${metric.top}px`,
                                      height: `${metric.height}px`,
                                      paddingTop: `${Math.max(0, metric.labelOffsetTop)}px`,
                                      lineHeight: 0,
                                    }
                                  : {
                                      display: 'none',
                                    }
                              }
                              className={`lj-editor-gutter-btn ${
                                isActive ? 'lj-editor-gutter-active' : ''
                              }`}
                            >
                              {idx + 1}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="lj-md-split-pane">
                      <MarkdownSourceEditor
                        ref={sourceEditorRef}
                        tabId={doc.tabId}
                        value={doc.content}
                        isMac={isMac}
                        isFullscreen={isFullscreen}
                        editorZoom={editorZoom}
                        onChange={(nextMd) => onContentChangeRef.current(nextMd)}
                        onSelectionChange={setSplitSelection}
                        onHistoryChange={setSplitHistoryState}
                        onLineMetricsChange={setSplitLineMetrics}
                        onShortcutAction={handleSourceShortcutAction}
                        onPasteImage={(file) => void saveAndInsertLocalImage(file)}
                        onOpenLink={handleSourceOpenLink}
                      />
                    </div>
                  </div>
                  {!previewCollapsed && (
                    <div
                      ref={previewContainerRef}
                      onClick={handlePreviewClick}
                      className={`markdown-preview min-w-0 rounded-lg border border-gray-200 bg-white p-4 text-gray-800 [&_img]:my-2 [&_img]:max-w-full [&_img]:rounded-lg [&_img]:border [&_img]:border-gray-200 ${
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
                  className={`markdown-preview rounded-lg border border-gray-200 bg-white p-5 text-gray-800 [&_img]:my-2 [&_img]:max-w-full [&_img]:rounded-lg [&_img]:border [&_img]:border-gray-200 ${
                    isFullscreen ? 'min-h-[65vh]' : 'min-h-[420px]'
                  }`}
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              )}
            </div>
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
            className="shrink-0 space-y-3 overflow-y-auto overscroll-contain pr-0.5"
          >
          <div className="rounded-xl border border-gray-200 bg-white p-3">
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
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-3">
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
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-3">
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
          </div>
        </aside>
        </>
      )}
    </div>
  );
});

MarkdownEditor.displayName = 'MarkdownEditor';
