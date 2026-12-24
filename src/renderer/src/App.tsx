import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronsLeft, ChevronsRight, Folder, RotateCcw, Sparkles } from 'lucide-react';
import { UI_COPY, normalizeLocale, type AppLocale } from '../../shared/i18n.js';
import type {
  AgentEditReviewState,
  BacklinkItem,
  EditorSelectionSnapshot,
  EditorViewMode,
  LocalDoc,
  LocalFolder,
  McpServerStatus,
  MenuAction,
  PersistedAppState,
  ThemePreference,
  UpdateStatusState,
  WorkspaceTree,
} from '../../shared/types.js';
import { LocalFolderTree } from './components/LocalFolderTree.js';
import { MarkdownEditor, type ActiveEditorDoc, type MarkdownEditorHandle } from './components/MarkdownEditor.js';
import { NativeModal } from './components/NativeModal.js';
import { FloatingTooltip } from './components/FloatingTooltip.js';
import { ResizeHandle } from './components/ResizeHandle.js';
import { formatShortcut } from './utils/shortcuts.js';
import {
  KnowledgeTreeCollapseIcon,
  KnowledgeTreeExpandIcon,
  OutlineCollapseIcon,
  OutlineExpandIcon,
  PanelToggleIconButton,
} from './components/PanelToggleIconButton.js';
import { QuickOpenModal } from './components/QuickOpenModal.js';
import { QuickSearchModal } from './components/QuickSearchModal.js';
import { HelpModal, type HelpSectionId } from './components/HelpModal.js';
import { SettingsModal, type SettingsTab } from './components/SettingsModal.js';
import { TitleBar } from './components/TitleBar.js';
import { UpdateModal } from './components/UpdateModal.js';
import { WelcomeView } from './components/WelcomeView.js';
import type { QuickOpenCandidate } from './utils/fuzzyMatch.js';
import { buildExportHtmlDocument, extractMarkdownHeadings } from './utils/markdown.js';
import {
  DEFAULT_EDITOR_ZOOM,
  MAX_EDITOR_ZOOM,
  MIN_EDITOR_ZOOM,
  clampZoom,
  computeWheelZoom,
  stepZoom,
} from './utils/zoom.js';
import {
  applyThemePreference,
  getStoredThemePreference,
  nextThemePreference,
  resolveDarkState,
} from './utils/theme.js';

interface TabState {
  tabId: string;
  filePath: string | null;
  title: string;
  content: string;
  savedContent: string;
  mtimeMs: number;
  size: number;
  externallyModified: boolean;
}

function makeUntitledTab(index: number): TabState {
  const title = index > 1 ? `未命名笔记 ${index}` : '未命名笔记';
  return {
    tabId: `untitled-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    filePath: null,
    title,
    content: `# ${title}\n\n`,
    savedContent: `# ${title}\n\n`,
    mtimeMs: 0,
    size: 0,
    externallyModified: false,
  };
}

function samePath(a: string, b: string): boolean {
  return a === b;
}

function isInsideDir(filePath: string, dirPath: string): boolean {
  const normFile = filePath.replace(/\\/g, '/');
  const normDir = dirPath.replace(/\\/g, '/').replace(/\/$/, '');
  return normFile.startsWith(`${normDir}/`) || normFile === normDir;
}

function rewritePrefix(targetPath: string, oldPrefix: string, newPrefix: string): string {
  const normTarget = targetPath.replace(/\\/g, '/');
  const normOld = oldPrefix.replace(/\\/g, '/').replace(/\/$/, '');
  const normNew = newPrefix.replace(/\\/g, '/').replace(/\/$/, '');
  if (normTarget === normOld) return newPrefix;
  if (normTarget.startsWith(`${normOld}/`)) {
    const rest = targetPath.slice(oldPrefix.length);
    return `${newPrefix}${rest}`;
  }
  return targetPath;
}

export const App: React.FC = () => {
  const isMac = useMemo(() => window.crystalAPI.getPlatform() === 'darwin', []);

  const [themePref, setThemePref] = useState<ThemePreference>(() => getStoredThemePreference());
  const [isDark, setIsDark] = useState<boolean>(() => applyThemePreference(getStoredThemePreference()));

  const [workspace, setWorkspace] = useState<WorkspaceTree | null>(null);
  const [recentWorkspaces, setRecentWorkspaces] = useState<string[]>([]);
  const [recentFiles, setRecentFiles] = useState<string[]>([]);
  const [autoSave, setAutoSave] = useState(true);
  const [mode, setMode] = useState<EditorViewMode>('wysiwyg');
  const [editorZoom, setEditorZoom] = useState<number>(DEFAULT_EDITOR_ZOOM);
  const [showLineNumbers, setShowLineNumbers] = useState<boolean>(true);

  const [tabs, setTabs] = useState<TabState[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);

  const [treeCollapsed, setTreeCollapsed] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickSearchInitialQuery, setQuickSearchInitialQuery] = useState('');
  const [agentReview, setAgentReview] = useState<AgentEditReviewState | null>(null);
  const modeRef = useRef<EditorViewMode>(mode);
  modeRef.current = mode;

  const [appVersion, setAppVersion] = useState('1.0.11');
  const [customUpdateServerUrl, setCustomUpdateServerUrl] = useState('');
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(true);
  const [customUpdatePublicKey, setCustomUpdatePublicKey] = useState('');
  const [updateState, setUpdateState] = useState<UpdateStatusState | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);

  const [mcpStatus, setMcpStatus] = useState<McpServerStatus | null>(null);
  const [mcpEnabled, setMcpEnabled] = useState(false);
  const [mcpPort, setMcpPort] = useState(47821);
  const [mcpRequireToken, setMcpRequireToken] = useState(false);
  const [mcpAuthToken, setMcpAuthToken] = useState('');
  const [locale, setLocale] = useState<AppLocale>('zh-CN');

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsModalTab, setSettingsModalTab] = useState<SettingsTab>('general');
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [helpModalSection, setHelpModalSection] = useState<HelpSectionId>('quickstart');

  const [treeWidth, setTreeWidth] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem('crystalmd-tree-width'));
      return Number.isFinite(n) && n >= 180 && n <= 420 ? n : 240;
    } catch {
      return 240;
    }
  });
  const [outlineWidth, setOutlineWidth] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem('crystalmd-outline-width'));
      return Number.isFinite(n) && n >= 168 && n <= 380 ? n : 208;
    } catch {
      return 208;
    }
  });
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem('crystalmd-inspector-width'));
      return Number.isFinite(n) && n >= 200 && n <= 400 ? n : 256;
    } catch {
      return 256;
    }
  });
  const [resizingPanel, setResizingPanel] = useState(false);
  const [treeEnterFromDock, setTreeEnterFromDock] = useState(false);
  const [outlineEnterFromDock, setOutlineEnterFromDock] = useState(false);
  const [dockMerged, setDockMerged] = useState(false);
  const [collapsingToDock, setCollapsingToDock] = useState(false);
  const dockAnimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const collapseDockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevWantBothCollapsedRef = useRef(false);
  const editorHandleRef = useRef<MarkdownEditorHandle | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('crystalmd-tree-width', String(treeWidth));
    } catch {}
  }, [treeWidth]);

  useEffect(() => {
    try {
      localStorage.setItem('crystalmd-outline-width', String(outlineWidth));
    } catch {}
  }, [outlineWidth]);

  useEffect(() => {
    try {
      localStorage.setItem('crystalmd-inspector-width', String(inspectorWidth));
    } catch {}
  }, [inspectorWidth]);

  useEffect(() => {
    return () => {
      if (dockAnimTimerRef.current) clearTimeout(dockAnimTimerRef.current);
      if (collapseDockTimerRef.current) clearTimeout(collapseDockTimerRef.current);
    };
  }, []);

  const triggerDockExpand = useCallback((opts: { expandTree?: boolean; expandOutline?: boolean }) => {
    if (dockAnimTimerRef.current) clearTimeout(dockAnimTimerRef.current);
    if (collapseDockTimerRef.current) {
      clearTimeout(collapseDockTimerRef.current);
      collapseDockTimerRef.current = null;
    }
    setCollapsingToDock(false);
    setDockMerged(false);
    if (opts.expandTree) {
      setTreeEnterFromDock(true);
      setTreeCollapsed(false);
    }
    if (opts.expandOutline) {
      setOutlineEnterFromDock(true);
      setOutlineOpen(true);
    }
    dockAnimTimerRef.current = setTimeout(() => {
      setTreeEnterFromDock(false);
      setOutlineEnterFromDock(false);
      dockAnimTimerRef.current = null;
    }, 420);
  }, []);

  const handleCollapseAllLeftPanels = useCallback(() => {
    if (dockAnimTimerRef.current) {
      clearTimeout(dockAnimTimerRef.current);
      dockAnimTimerRef.current = null;
    }
    setTreeEnterFromDock(false);
    setOutlineEnterFromDock(false);
    setTreeCollapsed(true);
    setOutlineOpen(false);
  }, []);

  const [saving, setSaving] = useState(false);
  const [saveStatusText, setSaveStatusText] = useState<string | null>(null);
  const [backlinks, setBacklinks] = useState<BacklinkItem[]>([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [confirmTrash, setConfirmTrash] = useState<{
    path: string;
    label: string;
    isDirectory: boolean;
  } | null>(null);
  const [trashing, setTrashing] = useState(false);

  const tabsRef = useRef<TabState[]>(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef<string | null>(activeTabId);
  activeTabIdRef.current = activeTabId;
  const workspaceRef = useRef<WorkspaceTree | null>(workspace);
  workspaceRef.current = workspace;
  const autoSaveRef = useRef(autoSave);
  autoSaveRef.current = autoSave;
  const untitledCounterRef = useRef(1);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exactZoomRef = useRef<number>(DEFAULT_EDITOR_ZOOM);
  const zoomSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commitEditorZoom = useCallback((nextExactZoom: number) => {
    const clampedExact = Math.min(MAX_EDITOR_ZOOM, Math.max(MIN_EDITOR_ZOOM, nextExactZoom));
    exactZoomRef.current = clampedExact;
    const rounded = clampZoom(clampedExact);
    setEditorZoom(rounded);
    if (zoomSaveTimerRef.current) clearTimeout(zoomSaveTimerRef.current);
    zoomSaveTimerRef.current = setTimeout(() => {
      zoomSaveTimerRef.current = null;
      void window.crystalAPI.saveState({ editorZoom: rounded });
    }, 300);
  }, []);

  const handleAdjustZoomByWheel = useCallback(
    (deltaY: number, deltaMode: number) => {
      const action = computeWheelZoom(deltaY, deltaMode);
      if (!action) return;
      if (action.kind === 'step') {
        commitEditorZoom(stepZoom(exactZoomRef.current, action.direction));
      } else {
        commitEditorZoom(exactZoomRef.current + action.delta);
      }
    },
    [commitEditorZoom]
  );

  useEffect(() => {
    return () => {
      if (zoomSaveTimerRef.current) clearTimeout(zoomSaveTimerRef.current);
    };
  }, []);

  const activeTab = useMemo(
    () => tabs.find((t) => t.tabId === activeTabId) ?? null,
    [tabs, activeTabId]
  );

  // Sync system color-scheme changes when themePref === 'system'
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      if (themePref === 'system') {
        setIsDark(applyThemePreference('system'));
      }
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [themePref]);

  const cycleTheme = useCallback(() => {
    setThemePref((prev) => {
      const next = nextThemePreference(prev);
      setIsDark(applyThemePreference(next));
      return next;
    });
  }, []);

  const syncPersistedTabs = useCallback((nextTabs: TabState[], nextActiveId: string | null) => {
    const openTabPaths = nextTabs.map((t) => t.filePath).filter((p): p is string => Boolean(p));
    const active = nextTabs.find((t) => t.tabId === nextActiveId);
    void window.crystalAPI.saveState({
      openTabPaths,
      activeTabPath: active?.filePath ?? null,
    });
  }, []);

  const refreshStateLists = useCallback(async () => {
    const st = await window.crystalAPI.getState();
    setRecentWorkspaces(st.recentWorkspaces);
    setRecentFiles(st.recentFiles);
  }, []);

  const refreshWorkspaceTree = useCallback(async () => {
    const ws = workspaceRef.current;
    if (!ws) return;
    try {
      const next = await window.crystalAPI.scanWorkspace(ws.rootPath);
      setWorkspace(next);
    } catch (err) {
      setErrorBanner((err as Error).message);
    }
  }, []);

  const openWorkspaceFolder = useCallback(
    async (rootPath: string) => {
      try {
        setErrorBanner(null);
        const tree = await window.crystalAPI.openWorkspace(rootPath);
        setWorkspace(tree);
        setTreeCollapsed(false);
        await refreshStateLists();
      } catch (err) {
        setErrorBanner(`无法打开文件夹：${(err as Error).message}`);
      }
    },
    [refreshStateLists]
  );

  const openFileInTab = useCallback(
    async (filePath: string) => {
      const existing = tabsRef.current.find((t) => t.filePath && samePath(t.filePath, filePath));
      if (existing) {
        setActiveTabId(existing.tabId);
        syncPersistedTabs(tabsRef.current, existing.tabId);
        return;
      }

      try {
        setErrorBanner(null);
        const res = await window.crystalAPI.readDoc(filePath);
        await window.crystalAPI.watchStandaloneFile(res.path);
        const newTab: TabState = {
          tabId: res.path,
          filePath: res.path,
          title: res.title,
          content: res.content,
          savedContent: res.content,
          mtimeMs: res.mtimeMs,
          size: res.size,
          externallyModified: false,
        };
        setTabs((prev) => {
          const next = [...prev.filter((t) => t.filePath || t.content !== t.savedContent), newTab];
          syncPersistedTabs(next, newTab.tabId);
          return next;
        });
        setActiveTabId(newTab.tabId);
        await refreshStateLists();
      } catch (err) {
        setErrorBanner(`打开文件失败：${(err as Error).message}`);
      }
    },
    [refreshStateLists, syncPersistedTabs]
  );

  const handleIncomingPaths = useCallback(
    async (paths: string[]) => {
      for (const p of paths) {
        const st = await window.crystalAPI.statPath(p);
        if (!st.exists) continue;
        if (st.isDirectory) {
          await openWorkspaceFolder(p);
        } else if (st.isMarkdown) {
          await openFileInTab(p);
        }
      }
    },
    [openFileInTab, openWorkspaceFolder]
  );

  // Initial bootstrap: restore last workspace / tabs + consume cold-start open-file paths
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const state: PersistedAppState = await window.crystalAPI.getState();
      if (cancelled) return;
      setRecentWorkspaces(state.recentWorkspaces);
      setRecentFiles(state.recentFiles);
      setAutoSave(state.autoSave);
      setMode(state.defaultMode || 'wysiwyg');
      const restoredZoom = clampZoom(state.editorZoom ?? DEFAULT_EDITOR_ZOOM);
      exactZoomRef.current = restoredZoom;
      setEditorZoom(restoredZoom);
      setShowLineNumbers(state.showLineNumbers ?? true);
      setCustomUpdateServerUrl(state.customUpdateServerUrl ?? '');
      setAutoCheckUpdates(state.autoCheckUpdates ?? true);
      setCustomUpdatePublicKey(state.customUpdatePublicKey ?? '');
      setMcpEnabled(state.mcpEnabled ?? false);
      setMcpPort(state.mcpPort ?? 47821);
      setMcpRequireToken(state.mcpRequireToken ?? false);
      setMcpAuthToken(state.mcpAuthToken ?? '');
      setLocale(normalizeLocale(state.locale));
      setIsDark(resolveDarkState(getStoredThemePreference()));

      const [ver, upState, initialMcpStatus] = await Promise.all([
        window.crystalAPI.getAppVersion(),
        window.crystalAPI.getUpdateState(),
        window.crystalAPI.getMcpStatus(),
      ]);
      if (!cancelled) {
        setAppVersion(ver);
        setUpdateState(upState);
        setMcpStatus(initialMcpStatus);
      }

      const pendingOpens = await window.crystalAPI.consumePendingOpens();
      if (cancelled) return;

      if (state.lastWorkspacePath) {
        try {
          const tree = await window.crystalAPI.openWorkspace(state.lastWorkspacePath);
          if (!cancelled) setWorkspace(tree);
        } catch {
          // Ignore disappeared workspace
        }
      }

      if (pendingOpens.length > 0) {
        await handleIncomingPaths(pendingOpens);
      } else if (state.openTabPaths.length > 0) {
        for (const p of state.openTabPaths) {
          await openFileInTab(p);
        }
        if (state.activeTabPath) {
          setActiveTabId(state.activeTabPath);
        }
      }
      await refreshStateLists();
    })();
    return () => {
      cancelled = true;
    };
  }, [handleIncomingPaths, openFileInTab, refreshStateLists]);

  // Listen for Finder open-file & second-instance open events
  useEffect(() => {
    return window.crystalAPI.onOpenPaths((paths) => {
      void handleIncomingPaths(paths);
    });
  }, [handleIncomingPaths]);

  // Listen for updater status events
  useEffect(() => {
    return window.crystalAPI.onUpdateStatus((next) => {
      setUpdateState(next);
      if (next.status === 'available' && next.manifest?.mandatory) {
        setUpdateModalOpen(true);
      }
    });
  }, []);

  // Listen for MCP server status events
  useEffect(() => {
    return window.crystalAPI.onMcpStatus((next) => {
      setMcpStatus(next);
    });
  }, []);

  // Listen for external file watcher events
  useEffect(() => {
    return window.crystalAPI.onFsEvent((event) => {
      if (event.type === 'tree-changed') {
        void refreshWorkspaceTree();
        return;
      }
      if (event.type === 'file-changed') {
        const target = tabsRef.current.find((t) => t.filePath === event.path);
        if (!target) return;
        const dirty = target.content !== target.savedContent;
        if (dirty) {
          setTabs((prev) =>
            prev.map((t) => (t.tabId === target.tabId ? { ...t, externallyModified: true } : t))
          );
        } else {
          void window.crystalAPI.readDoc(event.path).then((fresh) => {
            setTabs((prev) =>
              prev.map((t) =>
                t.tabId === target.tabId
                  ? {
                      ...t,
                      title: fresh.title,
                      content: fresh.content,
                      savedContent: fresh.content,
                      mtimeMs: fresh.mtimeMs,
                      size: fresh.size,
                      externallyModified: false,
                    }
                  : t
              )
            );
          });
        }
        return;
      }
      if (event.type === 'file-deleted') {
        setTabs((prev) => {
          const next = prev.filter((t) => t.filePath !== event.path);
          if (activeTabIdRef.current === event.path) {
            setActiveTabId(next[0]?.tabId ?? null);
          }
          syncPersistedTabs(next, next[0]?.tabId ?? null);
          return next;
        });
      }
    });
  }, [refreshWorkspaceTree, syncPersistedTabs]);

  const saveTabToDisk = useCallback(
    async (tab: TabState, forceSaveAs = false): Promise<void> => {
      let targetPath = forceSaveAs ? null : tab.filePath;
      if (!targetPath) {
        const defaultBase = workspaceRef.current
          ? `${workspaceRef.current.rootPath}/${tab.title}.md`
          : `${tab.title}.md`;
        targetPath = await window.crystalAPI.saveAsDialog(defaultBase);
        if (!targetPath) return;
      }

      setSaving(true);
      setErrorBanner(null);
      try {
        const res = await window.crystalAPI.writeDoc(targetPath, tab.content);
        const fileName = res.path.split(/[\\/]/).pop() || tab.title;
        const nextTitle = fileName.replace(/\.(md|markdown|mdown|mkd|mkdn)$/i, '');

        setTabs((prev) => {
          const next = prev.map((t) =>
            t.tabId === tab.tabId
              ? {
                  ...t,
                  tabId: res.path,
                  filePath: res.path,
                  title: nextTitle,
                  savedContent: tab.content,
                  mtimeMs: res.mtimeMs,
                  size: res.size,
                  externallyModified: false,
                }
              : t
          );
          if (activeTabIdRef.current === tab.tabId) {
            setActiveTabId(res.path);
          }
          syncPersistedTabs(next, activeTabIdRef.current === tab.tabId ? res.path : activeTabIdRef.current);
          return next;
        });

        setSaveStatusText('已保存');
        setTimeout(() => setSaveStatusText(null), 2500);
        if (workspaceRef.current && isInsideDir(res.path, workspaceRef.current.rootPath)) {
          await refreshWorkspaceTree();
        }
        await refreshStateLists();
      } catch (err) {
        setErrorBanner(`保存失败：${(err as Error).message}`);
      } finally {
        setSaving(false);
      }
    },
    [refreshStateLists, refreshWorkspaceTree, syncPersistedTabs]
  );

  // Debounced auto-save for disk-backed files
  useEffect(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (!autoSave || !activeTab || !activeTab.filePath) return;
    if (activeTab.content === activeTab.savedContent) return;

    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      const latest = tabsRef.current.find((t) => t.tabId === activeTab.tabId);
      if (latest && latest.filePath && latest.content !== latest.savedContent) {
        void saveTabToDisk(latest);
      }
    }, 1500);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [autoSave, activeTab?.tabId, activeTab?.content, activeTab?.savedContent, activeTab?.filePath, saveTabToDisk]);

  // Refresh backlinks when active document or inspector state changes
  useEffect(() => {
    if (!inspectorOpen || !workspace?.rootPath || !activeTab?.filePath) {
      setBacklinks([]);
      return;
    }
    let cancelled = false;
    void window.crystalAPI
      .findBacklinks(workspace.rootPath, activeTab.filePath)
      .then((items) => {
        if (!cancelled) setBacklinks(items);
      })
      .catch(() => {
        if (!cancelled) setBacklinks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [inspectorOpen, workspace?.rootPath, activeTab?.filePath, activeTab?.mtimeMs]);

  const handleNewNote = useCallback(async () => {
    if (workspaceRef.current) {
      try {
        const created = await window.crystalAPI.createNote(workspaceRef.current.rootPath, '新建笔记');
        await refreshWorkspaceTree();
        await openFileInTab(created.path);
      } catch (err) {
        setErrorBanner((err as Error).message);
      }
    } else {
      const next = makeUntitledTab(untitledCounterRef.current++);
      setTabs((prev) => [...prev, next]);
      setActiveTabId(next.tabId);
    }
  }, [openFileInTab, refreshWorkspaceTree]);

  const handleOpenFileDialog = useCallback(async () => {
    const paths = await window.crystalAPI.openFileDialog();
    for (const p of paths) {
      await openFileInTab(p);
    }
  }, [openFileInTab]);

  const handleOpenFolderDialog = useCallback(async () => {
    const folder = await window.crystalAPI.openFolderDialog();
    if (folder) {
      await openWorkspaceFolder(folder);
    }
  }, [openWorkspaceFolder]);

  const handleCloseTab = useCallback(
    async (tabId: string) => {
      const target = tabsRef.current.find((t) => t.tabId === tabId);
      if (target && target.filePath && target.content !== target.savedContent && autoSaveRef.current) {
        await saveTabToDisk(target);
      }
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.tabId === tabId);
        const next = prev.filter((t) => t.tabId !== tabId);
        let nextActive = activeTabIdRef.current;
        if (nextActive === tabId) {
          const fallback = next[Math.min(idx, next.length - 1)] ?? null;
          nextActive = fallback?.tabId ?? null;
          setActiveTabId(nextActive);
        }
        syncPersistedTabs(next, nextActive);
        return next;
      });
    },
    [saveTabToDisk, syncPersistedTabs]
  );

  const handleSelectTab = useCallback(
    async (nextTabId: string) => {
      const curr = tabsRef.current.find((t) => t.tabId === activeTabIdRef.current);
      if (curr && curr.tabId !== nextTabId && curr.filePath && curr.content !== curr.savedContent && autoSaveRef.current) {
        await saveTabToDisk(curr);
      }
      setActiveTabId(nextTabId);
      syncPersistedTabs(tabsRef.current, nextTabId);
    },
    [saveTabToDisk, syncPersistedTabs]
  );

  const handleCreateDocInTree = useCallback(
    async (parentDir: string, baseTitle?: string): Promise<LocalDoc | void> => {
      try {
        const created = await window.crystalAPI.createNote(parentDir, baseTitle);
        await refreshWorkspaceTree();
        await openFileInTab(created.path);
        return created;
      } catch (err) {
        setErrorBanner((err as Error).message);
      }
    },
    [openFileInTab, refreshWorkspaceTree]
  );

  const handleCreateFolderInTree = useCallback(
    async (parentDir: string, baseName?: string): Promise<LocalFolder | void> => {
      try {
        const created = await window.crystalAPI.createFolder(parentDir, baseName);
        await refreshWorkspaceTree();
        return created;
      } catch (err) {
        setErrorBanner((err as Error).message);
      }
    },
    [refreshWorkspaceTree]
  );

  const handleRenamePath = useCallback(
    async (oldPath: string, newName: string) => {
      try {
        const { oldPath: resolvedOld, newPath } = await window.crystalAPI.renamePath(oldPath, newName);
        if (resolvedOld === newPath) return;

        setTabs((prev) => {
          const next = prev.map((t) => {
            if (!t.filePath || !isInsideDir(t.filePath, resolvedOld)) return t;
            const nextFilePath = rewritePrefix(t.filePath, resolvedOld, newPath);
            const nextFileName = nextFilePath.split(/[\\/]/).pop() || t.title;
            const nextTitle = nextFileName.replace(/\.(md|markdown|mdown|mkd|mkdn)$/i, '');
            const nextTabId = t.tabId === t.filePath ? nextFilePath : t.tabId;
            return { ...t, tabId: nextTabId, filePath: nextFilePath, title: nextTitle };
          });
          if (activeTabIdRef.current && isInsideDir(activeTabIdRef.current, resolvedOld)) {
            const nextActive = rewritePrefix(activeTabIdRef.current, resolvedOld, newPath);
            setActiveTabId(nextActive);
            syncPersistedTabs(next, nextActive);
          } else {
            syncPersistedTabs(next, activeTabIdRef.current);
          }
          return next;
        });

        await refreshWorkspaceTree();
      } catch (err) {
        setErrorBanner((err as Error).message);
      }
    },
    [refreshWorkspaceTree, syncPersistedTabs]
  );

  const handleMovePath = useCallback(
    async (srcPath: string, destDir: string) => {
      try {
        const { oldPath, newPath } = await window.crystalAPI.movePath(srcPath, destDir);
        if (oldPath === newPath) return;

        setTabs((prev) => {
          const next = prev.map((t) => {
            if (!t.filePath || !isInsideDir(t.filePath, oldPath)) return t;
            const nextFilePath = rewritePrefix(t.filePath, oldPath, newPath);
            const nextTabId = t.tabId === t.filePath ? nextFilePath : t.tabId;
            return { ...t, tabId: nextTabId, filePath: nextFilePath };
          });
          if (activeTabIdRef.current && isInsideDir(activeTabIdRef.current, oldPath)) {
            const nextActive = rewritePrefix(activeTabIdRef.current, oldPath, newPath);
            setActiveTabId(nextActive);
            syncPersistedTabs(next, nextActive);
          } else {
            syncPersistedTabs(next, activeTabIdRef.current);
          }
          return next;
        });

        await refreshWorkspaceTree();
      } catch (err) {
        setErrorBanner((err as Error).message);
      }
    },
    [refreshWorkspaceTree, syncPersistedTabs]
  );

  const handleConfirmTrash = useCallback(async () => {
    if (!confirmTrash) return;
    setTrashing(true);
    try {
      const targetPath = confirmTrash.path;
      await window.crystalAPI.trashPath(targetPath);
      setConfirmTrash(null);

      setTabs((prev) => {
        const next = prev.filter((t) => !t.filePath || !isInsideDir(t.filePath, targetPath));
        let nextActive = activeTabIdRef.current;
        if (nextActive && !next.some((t) => t.tabId === nextActive)) {
          nextActive = next[0]?.tabId ?? null;
          setActiveTabId(nextActive);
        }
        syncPersistedTabs(next, nextActive);
        return next;
      });

      await refreshWorkspaceTree();
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setTrashing(false);
    }
  }, [confirmTrash, refreshWorkspaceTree, syncPersistedTabs]);

  const handleSelectWikiLink = useCallback(
    async (target: string) => {
      const clean = target.trim().replace(/\\/g, '/');
      if (!clean) return;

      // 1. Direct absolute path
      const directStat = await window.crystalAPI.statPath(clean);
      if (directStat.exists && directStat.isMarkdown) {
        await openFileInTab(clean);
        return;
      }

      // 2. Relative path against active document directory
      if (activeTab?.filePath) {
        const lastSlash = activeTab.filePath.replace(/\\/g, '/').lastIndexOf('/');
        const baseDir = lastSlash > 0 ? activeTab.filePath.slice(0, lastSlash) : '';
        if (baseDir) {
          const candidate = `${baseDir}/${clean}`;
          const st = await window.crystalAPI.statPath(candidate);
          if (st.exists && st.isMarkdown) {
            await openFileInTab(candidate);
            return;
          }
          const withMd = /\.(md|markdown)$/i.test(candidate) ? candidate : `${candidate}.md`;
          const stMd = await window.crystalAPI.statPath(withMd);
          if (stMd.exists && stMd.isMarkdown) {
            await openFileInTab(withMd);
            return;
          }
        }
      }

      // 3. Match by title or relative path inside active workspace
      const docs = workspaceRef.current?.docs || [];
      const matched =
        docs.find((d) => d.relativePath === clean || d.relativePath === `${clean}.md`) ||
        docs.find((d) => d.title.toLowerCase() === clean.toLowerCase()) ||
        docs.find((d) => d.fileName.toLowerCase() === clean.toLowerCase());
      if (matched) {
        await openFileInTab(matched.path);
        return;
      }

      setErrorBanner(`未找到目标笔记「${clean}」`);
    },
    [activeTab?.filePath, openFileInTab]
  );

  const handleExportHtml = useCallback(async () => {
    const current = tabsRef.current.find((t) => t.tabId === activeTabIdRef.current);
    if (!current) return;
    const html = buildExportHtmlDocument(current.title, current.content, isDark);
    const savedPath = await window.crystalAPI.exportHtml(current.title, html);
    if (savedPath) {
      setSaveStatusText('已导出 HTML');
      setTimeout(() => setSaveStatusText(null), 2500);
    }
  }, [isDark]);

  const handleExportPdf = useCallback(async () => {
    const current = tabsRef.current.find((t) => t.tabId === activeTabIdRef.current);
    if (!current) return;
    const html = buildExportHtmlDocument(current.title, current.content, false);
    const savedPath = await window.crystalAPI.exportPdf(current.title, html);
    if (savedPath) {
      setSaveStatusText('已导出 PDF');
      setTimeout(() => setSaveStatusText(null), 2500);
    }
  }, []);

  const handleToggleLineNumbers = useCallback(() => {
    setShowLineNumbers((prev) => {
      const next = !prev;
      void window.crystalAPI.saveState({ showLineNumbers: next });
      return next;
    });
  }, []);

  // Native menu actions & global keyboard shortcuts
  const handleMenuAction = useCallback(
    (action: MenuAction) => {
      const current = tabsRef.current.find((t) => t.tabId === activeTabIdRef.current);
      switch (action) {
        case 'new-note':
          void handleNewNote();
          break;
        case 'open-file':
          void handleOpenFileDialog();
          break;
        case 'open-folder':
          void handleOpenFolderDialog();
          break;
        case 'save':
          if (current) void saveTabToDisk(current, false);
          break;
        case 'save-as':
          if (current) void saveTabToDisk(current, true);
          break;
        case 'close-tab':
          if (current) void handleCloseTab(current.tabId);
          break;
        case 'undo': {
          const activeEl = document.activeElement;
          if (activeEl && activeEl.tagName === 'INPUT') {
            document.execCommand('undo');
          } else {
            editorHandleRef.current?.undo();
          }
          break;
        }
        case 'redo': {
          const activeEl = document.activeElement;
          if (activeEl && activeEl.tagName === 'INPUT') {
            document.execCommand('redo');
          } else {
            editorHandleRef.current?.redo();
          }
          break;
        }
        case 'export-html':
          void handleExportHtml();
          break;
        case 'export-pdf':
          void handleExportPdf();
          break;
        case 'toggle-tree':
          setTreeCollapsed((v) => !v);
          break;
        case 'toggle-outline':
          setOutlineOpen((v) => !v);
          break;
        case 'toggle-inspector':
          setInspectorOpen((v) => !v);
          break;
        case 'toggle-fullscreen':
          setIsFullscreen((v) => !v);
          break;
        case 'toggle-line-numbers':
          handleToggleLineNumbers();
          break;
        case 'quick-open':
          setQuickSearchOpen(false);
          setQuickOpenOpen(true);
          break;
        case 'quick-search':
          setQuickOpenOpen(false);
          setQuickSearchInitialQuery('');
          setQuickSearchOpen(true);
          break;
        case 'mode-wysiwyg':
          setMode('wysiwyg');
          void window.crystalAPI.saveState({ defaultMode: 'wysiwyg' });
          break;
        case 'mode-split':
          setMode('split');
          void window.crystalAPI.saveState({ defaultMode: 'split' });
          break;
        case 'mode-preview':
          setMode('preview');
          void window.crystalAPI.saveState({ defaultMode: 'preview' });
          break;
        case 'toggle-theme':
          cycleTheme();
          break;
        case 'zoom-in':
          commitEditorZoom(stepZoom(exactZoomRef.current, 'in'));
          break;
        case 'zoom-out':
          commitEditorZoom(stepZoom(exactZoomRef.current, 'out'));
          break;
        case 'zoom-reset':
          commitEditorZoom(DEFAULT_EDITOR_ZOOM);
          break;
        case 'check-updates':
          setUpdateModalOpen(true);
          void window.crystalAPI.checkForUpdates({ manual: true });
          break;
        case 'update-settings':
          setSettingsModalTab('updates');
          setSettingsModalOpen(true);
          break;
        case 'open-settings':
          setSettingsModalTab('general');
          setSettingsModalOpen(true);
          break;
        case 'open-mcp-settings':
          setSettingsModalTab('mcp');
          setSettingsModalOpen(true);
          break;
        case 'open-help':
          setHelpModalSection('quickstart');
          setHelpModalOpen(true);
          break;
      }
    },
    [
      commitEditorZoom,
      cycleTheme,
      handleCloseTab,
      handleExportHtml,
      handleExportPdf,
      handleNewNote,
      handleOpenFileDialog,
      handleOpenFolderDialog,
      handleToggleLineNumbers,
      saveTabToDisk,
    ]
  );

  useEffect(() => {
    return window.crystalAPI.onMenuAction(handleMenuAction);
  }, [handleMenuAction]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && isFullscreen && !quickSearchOpen && !quickOpenOpen && !updateModalOpen && !confirmTrash) {
        setIsFullscreen(false);
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const lower = e.key.toLowerCase();
      if (lower === 'k') {
        e.preventDefault();
        setQuickOpenOpen(false);
        setQuickSearchInitialQuery('');
        setQuickSearchOpen(true);
      } else if (lower === 'p') {
        e.preventDefault();
        setQuickSearchOpen(false);
        setQuickOpenOpen(true);
      } else if (lower === 's') {
        e.preventDefault();
        const current = tabsRef.current.find((t) => t.tabId === activeTabIdRef.current);
        if (current) void saveTabToDisk(current, e.shiftKey);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmTrash, isFullscreen, quickOpenOpen, quickSearchOpen, saveTabToDisk]);

  // Drag & drop OS files/folders anywhere onto the window
  const handleWindowDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      // Ignore internal tree drag-and-drop
      if (e.dataTransfer.types.includes('application/x-crystal-tree')) return;
      const files = Array.from(e.dataTransfer.files || []);
      if (files.length === 0) return;

      // Only intercept if at least one dropped item is a directory or markdown file (let editor handle images)
      const paths: string[] = [];
      let hasMarkdownOrDir = false;
      for (const f of files) {
        const p = window.crystalAPI.getPathForFile(f);
        if (!p) continue;
        const st = await window.crystalAPI.statPath(p);
        if (st.isDirectory || st.isMarkdown) {
          hasMarkdownOrDir = true;
          paths.push(p);
        }
      }
      if (!hasMarkdownOrDir) return;

      e.preventDefault();
      e.stopPropagation();
      await handleIncomingPaths(paths);
    },
    [handleIncomingPaths]
  );

  const quickOpenCandidates = useMemo<QuickOpenCandidate[]>(() => {
    const byPath = new Map<string, QuickOpenCandidate>();
    const recentIdxMap = new Map<string, number>();
    recentFiles.forEach((fp, idx) => recentIdxMap.set(fp, idx));

    const tabByPath = new Map<string, TabState>();
    const untitledTabs: TabState[] = [];
    for (const t of tabs) {
      if (t.filePath) tabByPath.set(t.filePath, t);
      else untitledTabs.push(t);
    }

    const wsRootNorm = workspace?.rootPath.replace(/\\/g, '/').replace(/\/$/, '') ?? null;

    if (workspace) {
      for (const d of workspace.docs) {
        const openTab = tabByPath.get(d.path);
        byPath.set(d.path, {
          id: d.path,
          filePath: d.path,
          title: d.title,
          fileName: d.fileName,
          relativePath: d.relativePath,
          isOpenTab: Boolean(openTab),
          isActiveTab: Boolean(openTab && openTab.tabId === activeTabId),
          isDirty: Boolean(openTab && openTab.content !== openTab.savedContent),
          recentIndex: recentIdxMap.get(d.path) ?? -1,
        });
      }
    }

    for (const t of tabs) {
      if (!t.filePath || byPath.has(t.filePath)) continue;
      const fileName = t.filePath.split(/[\\/]/).pop() || `${t.title}.md`;
      byPath.set(t.filePath, {
        id: t.filePath,
        filePath: t.filePath,
        title: t.title,
        fileName,
        relativePath: t.filePath,
        isOpenTab: true,
        isActiveTab: t.tabId === activeTabId,
        isDirty: t.content !== t.savedContent,
        recentIndex: recentIdxMap.get(t.filePath) ?? -1,
      });
    }

    for (let idx = 0; idx < recentFiles.length; idx++) {
      const fp = recentFiles[idx];
      if (byPath.has(fp)) continue;
      const fileName = fp.split(/[\\/]/).pop() || fp;
      const title = fileName.replace(/\.(md|markdown|mdown|mkd|mkdn)$/i, '');
      const normFp = fp.replace(/\\/g, '/');
      const rel =
        wsRootNorm && normFp.startsWith(`${wsRootNorm}/`) ? normFp.slice(wsRootNorm.length + 1) : fp;
      byPath.set(fp, {
        id: fp,
        filePath: fp,
        title,
        fileName,
        relativePath: rel,
        isOpenTab: false,
        isActiveTab: false,
        isDirty: false,
        recentIndex: idx,
      });
    }

    const list: QuickOpenCandidate[] = untitledTabs.map((t) => ({
      id: t.tabId,
      filePath: null,
      title: t.title,
      fileName: t.title,
      relativePath: '未保存草稿',
      isOpenTab: true,
      isActiveTab: t.tabId === activeTabId,
      isDirty: t.content !== t.savedContent,
      recentIndex: -1,
    }));

    return [...list, ...byPath.values()];
  }, [tabs, activeTabId, recentFiles, workspace]);

  const activeDocHeadings = useMemo(
    () => (activeTab ? extractMarkdownHeadings(activeTab.content) : []),
    [activeTab?.content]
  );

  const activeDocLineCount = useMemo(
    () => (activeTab ? activeTab.content.split('\n').length : 0),
    [activeTab?.content]
  );

  const editorDocProp: ActiveEditorDoc | null = activeTab
    ? {
        tabId: activeTab.tabId,
        filePath: activeTab.filePath,
        title: activeTab.title,
        content: activeTab.content,
        isDirty: activeTab.content !== activeTab.savedContent,
        mtimeMs: activeTab.mtimeMs,
        size: activeTab.size,
        externallyModified: activeTab.externallyModified,
      }
    : null;

  const wantBothCollapsed = Boolean(workspace && editorDocProp && treeCollapsed && !outlineOpen && !isFullscreen);

  useEffect(() => {
    if (collapseDockTimerRef.current) {
      clearTimeout(collapseDockTimerRef.current);
      collapseDockTimerRef.current = null;
    }

    if (wantBothCollapsed) {
      if (!prevWantBothCollapsedRef.current) {
        const reducedMotion =
          typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (reducedMotion) {
          setCollapsingToDock(false);
          setDockMerged(true);
        } else {
          setCollapsingToDock(true);
          setDockMerged(false);
          collapseDockTimerRef.current = setTimeout(() => {
            setCollapsingToDock(false);
            setDockMerged(true);
            collapseDockTimerRef.current = null;
          }, 320);
        }
      } else if (!collapsingToDock) {
        setDockMerged(true);
      }
    } else {
      setCollapsingToDock(false);
      setDockMerged(false);
    }

    prevWantBothCollapsedRef.current = wantBothCollapsed;
  }, [wantBothCollapsed]);

  const handleAcceptAgentReview = useCallback(() => {
    editorHandleRef.current?.clearAgentHighlight();
    setAgentReview(null);
  }, []);

  const handleUndoAgentReview = useCallback(() => {
    setAgentReview((curr) => {
      if (curr) {
        editorHandleRef.current?.revertAgentEdit(curr);
      }
      return null;
    });
  }, []);

  // Dismiss review bubble if user switches to a different tab
  useEffect(() => {
    if (agentReview && activeTabId !== agentReview.tabId) {
      setAgentReview(null);
    }
  }, [activeTabId, agentReview]);

  // MCP live editor command router (127.0.0.1 Streamable HTTP bridge)
  useEffect(() => {
    const unsubscribe = window.crystalAPI.onMcpRequest(async (req) => {
      const replyOk = (data: unknown) =>
        window.crystalAPI.sendMcpResponse({ id: req.id, ok: true, data });
      const replyErr = (err: unknown) =>
        window.crystalAPI.sendMcpResponse({
          id: req.id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });

      try {
        const currentTabs = tabsRef.current;
        const currentActiveId = activeTabIdRef.current;
        const currentActive = currentTabs.find((t) => t.tabId === currentActiveId) ?? null;

        if (req.tool === 'get_editor_context') {
          const snap = currentActive ? editorHandleRef.current?.getSelectionSnapshot() : null;
          const headings = currentActive
            ? extractMarkdownHeadings(currentActive.content).map((h, index) => ({
                index,
                level: h.level,
                text: h.text,
                lineNumber: (h.lineIndex ?? 0) + 1,
              }))
            : [];
          const payload: EditorSelectionSnapshot = {
            tabId: currentActive?.tabId ?? null,
            filePath: currentActive?.filePath ?? null,
            title: currentActive?.title ?? '',
            mode: modeRef.current,
            dirty: currentActive ? currentActive.content !== currentActive.savedContent : false,
            selectedText: snap?.selectedText ?? '',
            hasSelection: snap?.hasSelection ?? false,
            from: snap?.from ?? 0,
            to: snap?.to ?? 0,
            cursorLine: snap?.cursorLine,
            contextBefore: snap?.contextBefore ?? '',
            contextAfter: snap?.contextAfter ?? '',
            openTabs: currentTabs.map((t) => ({
              tabId: t.tabId,
              filePath: t.filePath,
              title: t.title,
              dirty: t.content !== t.savedContent,
              active: t.tabId === currentActiveId,
            })),
            headings,
          };
          replyOk(payload);
          return;
        }

        if (req.tool === 'replace_selection' || req.tool === 'insert_at_cursor') {
          if (!currentActive || !editorHandleRef.current) {
            replyErr('当前没有打开的编辑标签页');
            return;
          }
          const markdown =
            req.tool === 'replace_selection'
              ? String(req.args.newMarkdown ?? '')
              : String(req.args.markdown ?? '');
          const position = req.args.position === 'end' ? 'end' : 'cursor';
          const expectedSelection =
            typeof req.args.expectedSelection === 'string'
              ? req.args.expectedSelection
              : undefined;
          const summary =
            typeof req.args.summary === 'string' && req.args.summary.trim()
              ? req.args.summary.trim()
              : req.tool === 'replace_selection'
              ? 'Agent 已替换选中内容'
              : 'Agent 已插入内容';

          const res = editorHandleRef.current.applyAgentEdit({
            action: req.tool,
            markdown,
            position,
            expectedSelection,
          });
          if (!res.ok) {
            replyErr(res.error || '编辑操作失败');
            return;
          }

          setAgentReview({
            id: req.id,
            tabId: currentActive.tabId,
            mode: modeRef.current,
            action: req.tool,
            summary,
            oldText: res.oldText ?? '',
            newText: res.newText ?? markdown,
            prevContent: res.prevContent ?? currentActive.content,
            prevSelectionFrom: res.prevSelectionFrom,
            prevSelectionTo: res.prevSelectionTo,
            createdAt: Date.now(),
          });

          replyOk({
            ok: true,
            filePath: currentActive.filePath,
            mode: modeRef.current,
            range: res.range,
            pendingUserReview: true,
            message: '已在编辑器高亮显示修改处，并弹出确认/撤销浮窗。',
          });
          return;
        }

        if (req.tool === 'open_and_focus') {
          const filePath = String(req.args.filePath ?? '').trim();
          if (!filePath) {
            replyErr('缺少 filePath 参数');
            return;
          }
          await openFileInTab(filePath);
          const lineNumber =
            typeof req.args.lineNumber === 'number' ? req.args.lineNumber : undefined;
          const headingIndex =
            typeof req.args.headingIndex === 'number' ? req.args.headingIndex : undefined;
          if (lineNumber !== undefined || headingIndex !== undefined) {
            requestAnimationFrame(() => {
              if (headingIndex !== undefined) {
                editorHandleRef.current?.jumpToHeadingIndex(headingIndex);
              } else if (lineNumber !== undefined) {
                editorHandleRef.current?.jumpToLine(lineNumber);
              }
            });
          }
          replyOk({ ok: true, filePath, lineNumber, headingIndex });
          return;
        }

        if (req.tool === 'editor_control') {
          const action = String(req.args.action ?? '');
          if (action === 'undo') {
            if (agentReview) {
              handleUndoAgentReview();
            } else {
              editorHandleRef.current?.undo();
            }
            replyOk({ ok: true, action });
            return;
          }
          if (action === 'redo') {
            editorHandleRef.current?.redo();
            replyOk({ ok: true, action });
            return;
          }
          if (action === 'save') {
            if (!currentActive) {
              replyErr('当前没有激活的标签页');
              return;
            }
            await saveTabToDisk(currentActive, false);
            replyOk({
              ok: true,
              action,
              filePath: currentActive.filePath,
              pendingUserReview: Boolean(agentReview),
            });
            return;
          }
          if (action === 'set_mode') {
            const nextMode = req.args.mode as EditorViewMode | undefined;
            if (nextMode !== 'wysiwyg' && nextMode !== 'split' && nextMode !== 'preview') {
              replyErr('mode 必须是 wysiwyg / split / preview 之一');
              return;
            }
            setMode(nextMode);
            replyOk({ ok: true, action, mode: nextMode });
            return;
          }
          replyErr(`不支持的 editor_control action: ${action}`);
          return;
        }

        replyErr(`未知工具: ${req.tool}`);
      } catch (err) {
        replyErr(err);
      }
    });

    return () => unsubscribe();
  }, [agentReview, handleUndoAgentReview, openFileInTab, saveTabToDisk]);

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => void handleWindowDrop(e)}
      className="flex h-screen w-screen flex-col overflow-hidden bg-white text-gray-900"
    >
      <TitleBar
        isMac={isMac}
        locale={locale}
        tabs={tabs.map((t) => ({
          tabId: t.tabId,
          filePath: t.filePath,
          title: t.title,
          isDirty: t.content !== t.savedContent,
        }))}
        activeTabId={activeTabId}
        themePref={themePref}
        inspectorOpen={inspectorOpen}
        updateState={updateState}
        mcpRunning={Boolean(mcpStatus?.running)}
        onSelectTab={(id) => void handleSelectTab(id)}
        onCloseTab={(id) => void handleCloseTab(id)}
        onNewNote={() => void handleNewNote()}
        onOpenQuickOpen={() => {
          setQuickSearchOpen(false);
          setQuickOpenOpen(true);
        }}
        onOpenQuickSearch={() => {
          setQuickOpenOpen(false);
          setQuickSearchInitialQuery('');
          setQuickSearchOpen(true);
        }}
        onOpenUpdates={() => {
          setUpdateModalOpen(true);
        }}
        onOpenHelp={() => {
          setHelpModalSection('quickstart');
          setHelpModalOpen(true);
        }}
        onOpenSettings={() => {
          setSettingsModalTab('general');
          setSettingsModalOpen(true);
        }}
        onCycleTheme={cycleTheme}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
      />

      {errorBanner && (
        <div className="flex items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-xs text-rose-700">
          <span className="truncate">{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="rounded px-1.5 py-0.5 text-rose-600 hover:bg-rose-100"
          >
            关闭
          </button>
        </div>
      )}

      {/* Main Desktop Workspace Layout */}
      <main className="flex min-h-0 flex-1 gap-0 overflow-hidden bg-white p-0">
        {/* Unified Vertical Collapsed Dock when BOTH Directory and Outline are collapsed */}
        {dockMerged && (
          <aside
            aria-label="侧栏快捷展开"
            className="crystal-dock-enter flex w-10 shrink-0 flex-col items-center gap-1 self-stretch border-r border-gray-200 bg-white p-1"
          >
            <PanelToggleIconButton
              expanded={false}
              onToggle={() => triggerDockExpand({ expandTree: true })}
              expandLabel="展开本地目录"
              collapseLabel="收起本地目录"
              shortcut={formatShortcut(isMac, 'Mod+\\')}
              expandIcon={<KnowledgeTreeExpandIcon className="h-4 w-4" />}
              collapseIcon={<KnowledgeTreeCollapseIcon className="h-4 w-4" />}
              tooltipPlacement="right"
              className="shrink-0"
            />
            <div className="h-px w-5 bg-gray-200" aria-hidden="true" />
            <PanelToggleIconButton
              expanded={false}
              onToggle={() => triggerDockExpand({ expandOutline: true })}
              expandLabel="展开文档大纲"
              collapseLabel="收起文档大纲"
              shortcut={formatShortcut(isMac, 'Mod+Shift+\\')}
              expandIcon={<OutlineExpandIcon className="h-4 w-4" />}
              collapseIcon={<OutlineCollapseIcon className="h-4 w-4" />}
              tooltipPlacement="right"
              className="shrink-0"
            />
            <div className="h-px w-5 bg-gray-200" aria-hidden="true" />
            <FloatingTooltip label="同时展开目录与大纲" placement="right" className="shrink-0">
              <button
                type="button"
                aria-label="同时展开目录与大纲"
                onClick={() => triggerDockExpand({ expandTree: true, expandOutline: true })}
                className="lj-panel-toggle-neutral flex h-8 w-8 items-center justify-center rounded-lg transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400/50 active:scale-95"
              >
                <ChevronsRight className="h-4 w-4" />
              </button>
            </FloatingTooltip>
          </aside>
        )}

        {/* Left Collapsible & Resizable Local Workspace Folder Tree */}
        {workspace && !dockMerged && (
          <>
            <section
              aria-label="本地目录树"
              data-collapsed={treeCollapsed ? 'true' : 'false'}
              data-from-dock={treeEnterFromDock ? 'true' : undefined}
              data-collapsing-to-dock={collapsingToDock ? 'true' : undefined}
              style={treeCollapsed ? undefined : { width: `${treeWidth}px` }}
              className={`lj-wiki-panel relative z-10 flex shrink-0 flex-col self-stretch border-r border-gray-200 bg-white hover:z-30 focus-within:z-30 ${
                resizingPanel ? 'lj-wiki-panel-resizing' : ''
              } ${
                treeCollapsed
                  ? 'w-10 p-1'
                  : 'px-2.5 py-2'
              }`}
            >
              <div className="flex shrink-0 items-center gap-0.5">
                <div
                  className={`flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    treeCollapsed
                      ? 'pointer-events-none max-w-0 -translate-x-2 opacity-0'
                      : 'translate-x-0 opacity-100'
                  }`}
                  aria-hidden={treeCollapsed}
                >
                  <Folder className="h-3.5 w-3.5 shrink-0 text-gray-500" />
                  <h3 className="truncate text-xs font-semibold text-gray-900">本地目录</h3>
                  <span className="shrink-0 rounded-md bg-gray-50 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-gray-500">
                    {workspace.folders.length} · {workspace.docs.length}
                  </span>
                </div>
                {!treeCollapsed && editorDocProp && (
                  <FloatingTooltip label="一键收起目录与大纲" placement="bottom" className="shrink-0">
                    <button
                      type="button"
                      aria-label="一键收起目录与大纲"
                      onClick={handleCollapseAllLeftPanels}
                      className="lj-panel-toggle-neutral flex h-7 w-7 items-center justify-center rounded-lg transition-colors duration-200 active:scale-95"
                    >
                      <ChevronsLeft className="h-3.5 w-3.5" />
                    </button>
                  </FloatingTooltip>
                )}
                <PanelToggleIconButton
                  expanded={!treeCollapsed}
                  initialPulse={treeEnterFromDock}
                  onToggle={() => setTreeCollapsed((v) => !v)}
                  expandLabel="展开本地目录"
                  collapseLabel="收起本地目录"
                  shortcut={formatShortcut(isMac, 'Mod+\\')}
                  expandIcon={<KnowledgeTreeExpandIcon className="h-4 w-4" />}
                  collapseIcon={<KnowledgeTreeCollapseIcon className="h-4 w-4" />}
                  className="shrink-0"
                />
              </div>

              <div
                aria-hidden={treeCollapsed}
                inert={treeCollapsed}
                className={`lj-wiki-panel-body grid min-h-0 flex-1 ${
                  treeCollapsed ? 'pointer-events-none grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'
                }`}
              >
                <div className="flex min-h-0 flex-col overflow-hidden">
                  <div
                    className={`flex min-h-0 flex-1 flex-col pt-2 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      treeCollapsed ? '-translate-x-2' : 'translate-x-0'
                    }`}
                  >
                    <div className="mb-1.5 border-t border-gray-100" />
                    <LocalFolderTree
                      rootPath={workspace.rootPath}
                      rootName={workspace.rootName}
                      folders={workspace.folders}
                      docs={workspace.docs}
                      activeDocPath={activeTab?.filePath ?? null}
                      onSelectDoc={(p) => void openFileInTab(p)}
                      onCreateDoc={handleCreateDocInTree}
                      onCreateFolder={handleCreateFolderInTree}
                      onRenamePath={handleRenamePath}
                      onMovePath={handleMovePath}
                      onTrashPath={(p, label, isDirectory) => setConfirmTrash({ path: p, label, isDirectory })}
                      onRevealInFolder={(p) => void window.crystalAPI.revealInFolder(p)}
                      onRefresh={() => void refreshWorkspaceTree()}
                      onChangeWorkspace={() => void handleOpenFolderDialog()}
                    />
                  </div>
                </div>
              </div>
            </section>
            {!treeCollapsed && !collapsingToDock && (
              <ResizeHandle
                label="拖拽调整本地目录宽度"
                onResizeStateChange={setResizingPanel}
                onResizeDelta={(dx) =>
                  setTreeWidth((w) => Math.min(420, Math.max(180, w + dx)))
                }
              />
            )}
          </>
        )}

        {/* Active Editor or Welcome Screen */}
        {editorDocProp ? (
          <MarkdownEditor
            ref={editorHandleRef}
            key={editorDocProp.tabId}
            doc={editorDocProp}
            isMac={isMac}
            mode={mode}
            onModeChange={(nextMode) => {
              setMode(nextMode);
              void window.crystalAPI.saveState({ defaultMode: nextMode });
            }}
            editorZoom={editorZoom}
            onSetZoom={(nextPercent) => commitEditorZoom(nextPercent)}
            onAdjustZoomByWheel={handleAdjustZoomByWheel}
            workspaceRoot={workspace?.rootPath ?? null}
            workspaceFolders={workspace?.folders ?? []}
            workspaceDocs={workspace?.docs ?? []}
            backlinks={backlinks}
            outlineOpen={outlineOpen}
            outlineWidth={outlineWidth}
            onResizeOutline={(dx) => setOutlineWidth((w) => Math.min(380, Math.max(168, w + dx)))}
            inspectorWidth={inspectorWidth}
            onResizeInspector={(dx) => setInspectorWidth((w) => Math.min(400, Math.max(200, w - dx)))}
            resizingPanel={resizingPanel}
            onResizeStateChange={setResizingPanel}
            outlineEnterFromDock={outlineEnterFromDock}
            hideCollapsedOutlineRail={dockMerged}
            outlineCollapsingToDock={collapsingToDock}
            onToggleOutline={() => setOutlineOpen((v) => !v)}
            onCollapseAllLeftPanels={workspace ? handleCollapseAllLeftPanels : undefined}
            inspectorOpen={inspectorOpen}
            onToggleInspector={() => setInspectorOpen((v) => !v)}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => setIsFullscreen((v) => !v)}
            showLineNumbers={showLineNumbers}
            onToggleLineNumbers={handleToggleLineNumbers}
            autoSaveEnabled={autoSave}
            saving={saving}
            saveStatusText={saveStatusText}
            onContentChange={(nextMd) => {
              setTabs((prev) =>
                prev.map((t) => (t.tabId === editorDocProp.tabId ? { ...t, content: nextMd } : t))
              );
            }}
            onSave={() => {
              const current = tabsRef.current.find((t) => t.tabId === editorDocProp.tabId);
              return current ? saveTabToDisk(current, false) : Promise.resolve();
            }}
            onSaveAs={() => {
              const current = tabsRef.current.find((t) => t.tabId === editorDocProp.tabId);
              return current ? saveTabToDisk(current, true) : Promise.resolve();
            }}
            onRenameFile={handleRenamePath}
            onTrashFile={(p, label) => setConfirmTrash({ path: p, label, isDirectory: false })}
            onSelectWikiLink={(target) => void handleSelectWikiLink(target)}
            onReloadFromDisk={async () => {
              if (!editorDocProp.filePath) return;
              const fresh = await window.crystalAPI.readDoc(editorDocProp.filePath);
              setTabs((prev) =>
                prev.map((t) =>
                  t.tabId === editorDocProp.tabId
                    ? {
                        ...t,
                        title: fresh.title,
                        content: fresh.content,
                        savedContent: fresh.content,
                        mtimeMs: fresh.mtimeMs,
                        size: fresh.size,
                        externallyModified: false,
                      }
                    : t
                )
              );
            }}
            onKeepLocalOverDisk={() => {
              setTabs((prev) =>
                prev.map((t) => (t.tabId === editorDocProp.tabId ? { ...t, externallyModified: false } : t))
              );
            }}
            onExportHtml={handleExportHtml}
            onExportPdf={handleExportPdf}
            onRevealInFolder={(p) => void window.crystalAPI.revealInFolder(p)}
            onOpenContainingWorkspace={(filePath) => {
              const norm = filePath.replace(/\\/g, '/');
              const lastSlash = norm.lastIndexOf('/');
              const dir = lastSlash > 0 ? filePath.slice(0, lastSlash) : filePath;
              void openWorkspaceFolder(dir);
            }}
          />
        ) : (
          <WelcomeView
            isMac={isMac}
            locale={locale}
            recentWorkspaces={recentWorkspaces}
            recentFiles={recentFiles}
            onNewNote={() => void handleNewNote()}
            onOpenFile={() => void handleOpenFileDialog()}
            onOpenFolder={() => void handleOpenFolderDialog()}
            onSelectWorkspace={(ws) => void openWorkspaceFolder(ws)}
            onSelectFile={(fp) => void openFileInTab(fp)}
            onRemoveRecentWorkspace={(ws) => {
              void window.crystalAPI.removeRecentWorkspace(ws).then((st) => {
                setRecentWorkspaces(st.recentWorkspaces);
              });
            }}
            onClearRecentWorkspaces={() => {
              void window.crystalAPI.clearRecentWorkspaces().then((st) => {
                setRecentWorkspaces(st.recentWorkspaces);
              });
            }}
            onRemoveRecentFile={(fp) => {
              void window.crystalAPI.removeRecentFile(fp).then((st) => {
                setRecentFiles(st.recentFiles);
              });
            }}
            onClearRecentFiles={() => {
              void window.crystalAPI.clearRecentFiles().then((st) => {
                setRecentFiles(st.recentFiles);
              });
            }}
          />
        )}
      </main>

      {/* Quick Open (Go to File) Modal */}
      <QuickOpenModal
        open={quickOpenOpen}
        isMac={isMac}
        candidates={quickOpenCandidates}
        hasActiveDoc={Boolean(activeTab)}
        activeDocTitle={activeTab?.title ?? null}
        activeDocLineCount={activeDocLineCount}
        activeHeadings={activeDocHeadings}
        hasWorkspace={Boolean(workspace)}
        onClose={() => setQuickOpenOpen(false)}
        onSelectCandidate={(candidate, lineNumber) => {
          const runOpen = async () => {
            if (candidate.filePath) {
              await openFileInTab(candidate.filePath);
            } else {
              await handleSelectTab(candidate.id);
            }
            if (lineNumber !== null) {
              setTimeout(() => {
                editorHandleRef.current?.jumpToLine(lineNumber);
              }, 70);
            }
          };
          void runOpen();
        }}
        onJumpToLine={(lineNumber) => editorHandleRef.current?.jumpToLine(lineNumber)}
        onJumpToHeading={(headingIndex) => editorHandleRef.current?.jumpToHeadingIndex(headingIndex)}
        onSwitchToFullTextSearch={(initialQuery) => {
          setQuickSearchInitialQuery(initialQuery);
          setQuickSearchOpen(true);
        }}
        onOpenFolder={() => void handleOpenFolderDialog()}
        onOpenFile={() => void handleOpenFileDialog()}
      />

      {/* Quick Search Modal */}
      <QuickSearchModal
        open={quickSearchOpen}
        workspaceRoot={workspace?.rootPath ?? null}
        initialQuery={quickSearchInitialQuery}
        onClose={() => setQuickSearchOpen(false)}
        onSelectFile={(p) => void openFileInTab(p)}
      />

      {/* Software Update Modal */}
      <UpdateModal
        open={updateModalOpen}
        locale={locale}
        updateState={updateState}
        appVersion={appVersion}
        customServerUrl={customUpdateServerUrl}
        onClose={() => setUpdateModalOpen(false)}
        onCheckUpdates={async () => {
          await window.crystalAPI.checkForUpdates({ manual: true });
        }}
        onDownloadUpdate={async () => {
          await window.crystalAPI.downloadUpdate();
        }}
        onInstallUpdate={() => window.crystalAPI.installDownloadedUpdate()}
        onSkipVersion={(ver) => window.crystalAPI.skipUpdateVersion(ver)}
        onOpenUpdateSettings={() => {
          setSettingsModalTab('updates');
          setSettingsModalOpen(true);
        }}
      />

      {/* Unified Settings Modal */}
      <SettingsModal
        open={settingsModalOpen}
        initialTab={settingsModalTab}
        locale={locale}
        themePref={themePref}
        defaultMode={mode}
        autoSave={autoSave}
        showLineNumbers={showLineNumbers}
        editorZoom={editorZoom}
        recentWorkspacesCount={recentWorkspaces.length}
        recentFilesCount={recentFiles.length}
        mcpStatus={mcpStatus}
        mcpEnabled={mcpEnabled}
        mcpPort={mcpPort}
        mcpRequireToken={mcpRequireToken}
        mcpAuthToken={mcpAuthToken}
        appVersion={appVersion}
        updateState={updateState}
        customServerUrl={customUpdateServerUrl}
        autoCheckUpdates={autoCheckUpdates}
        customPublicKey={customUpdatePublicKey}
        onClose={() => setSettingsModalOpen(false)}
        onChangeLocale={async (nextLocale) => {
          const saved = await window.crystalAPI.saveState({ locale: nextLocale });
          setLocale(normalizeLocale(saved.locale));
        }}
        onChangeTheme={(pref) => {
          setThemePref(pref);
          setIsDark(applyThemePreference(pref));
          void window.crystalAPI.setThemeSource(pref);
        }}
        onSaveGeneralSettings={async (patch) => {
          const saved = await window.crystalAPI.saveState(patch);
          if (patch.defaultMode !== undefined) {
            setMode(saved.defaultMode);
          }
          if (patch.autoSave !== undefined) {
            setAutoSave(saved.autoSave);
          }
          if (patch.showLineNumbers !== undefined) {
            setShowLineNumbers(saved.showLineNumbers);
          }
          if (patch.editorZoom !== undefined) {
            commitEditorZoom(saved.editorZoom);
          }
        }}
        onClearRecentWorkspaces={async () => {
          const saved = await window.crystalAPI.clearRecentWorkspaces();
          setRecentWorkspaces(saved.recentWorkspaces);
        }}
        onClearRecentFiles={async () => {
          const saved = await window.crystalAPI.clearRecentFiles();
          setRecentFiles(saved.recentFiles);
        }}
        onApplyMcpConfig={async (config) => {
          const status = await window.crystalAPI.applyMcpConfig(config);
          setMcpEnabled(config.enabled);
          setMcpPort(status.port);
          setMcpRequireToken(config.requireToken);
          setMcpStatus(status);
          return status;
        }}
        onRegenerateMcpToken={async () => {
          const res = await window.crystalAPI.regenerateMcpToken();
          setMcpAuthToken(res.token);
          setMcpStatus(res.status);
          return res;
        }}
        onSaveUpdateSettings={async (patch) => {
          const saved = await window.crystalAPI.saveState(patch);
          setCustomUpdateServerUrl(saved.customUpdateServerUrl);
          setAutoCheckUpdates(saved.autoCheckUpdates);
          setCustomUpdatePublicKey(saved.customUpdatePublicKey);
        }}
        onCheckUpdatesNow={async () => {
          setUpdateModalOpen(true);
          await window.crystalAPI.checkForUpdates({ manual: true });
        }}
        onOpenHelpSection={(section) => {
          setHelpModalSection(section);
          setHelpModalOpen(true);
        }}
      />

      {/* Built-in Local Help Manual Modal */}
      <HelpModal
        open={helpModalOpen}
        locale={locale}
        initialSection={helpModalSection}
        isMac={isMac}
        mcpPort={mcpStatus?.port ?? mcpPort}
        mcpRunning={Boolean(mcpStatus?.running)}
        onClose={() => setHelpModalOpen(false)}
        onOpenSettings={(nextTab) => {
          setSettingsModalTab(nextTab);
          setSettingsModalOpen(true);
        }}
      />

      {/* Confirm Move-to-Trash Modal */}
      <NativeModal
        open={Boolean(confirmTrash)}
        onClose={() => {
          if (!trashing) setConfirmTrash(null);
        }}
        title={
          confirmTrash?.isDirectory
            ? UI_COPY[locale].trashModal.titleDir
            : UI_COPY[locale].trashModal.titleFile
        }
        maxWidthClass="max-w-md"
      >
        {confirmTrash && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
              <div className="font-semibold">
                {UI_COPY[locale].trashModal.confirmPrefix}
                {confirmTrash.isDirectory
                  ? UI_COPY[locale].trashModal.dir
                  : UI_COPY[locale].trashModal.file}
                「{confirmTrash.label}」{UI_COPY[locale].trashModal.confirmSuffix}
              </div>
              <p className="mt-1.5 text-amber-800">
                {UI_COPY[locale].trashModal.hint}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                disabled={trashing}
                onClick={() => setConfirmTrash(null)}
                className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50"
              >
                {UI_COPY[locale].common.cancel}
              </button>
              <button
                type="button"
                disabled={trashing}
                onClick={() => void handleConfirmTrash()}
                className="rounded-lg bg-rose-600 px-3 py-1.5 font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {trashing ? UI_COPY[locale].trashModal.working : UI_COPY[locale].trashModal.ok}
              </button>
            </div>
          </div>
        )}
      </NativeModal>

      {/* Floating Agent Edit Review Bubble */}
      {agentReview && (
        <div
          className="lj-agent-review-bubble"
          role="status"
          aria-live="polite"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-xs font-semibold">
                {agentReview.summary}
              </span>
              <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 font-mono text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300">
                {agentReview.oldText.length > 0 ? `-${agentReview.oldText.length} ` : ''}
                +{agentReview.newText.length} {UI_COPY[locale].common.charsUnit}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleUndoAgentReview}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--lj-border-strong)] bg-[var(--lj-surface)] px-2.5 py-1 text-xs font-medium text-[var(--lj-text)] transition hover:bg-[var(--lj-hover)]"
              title={UI_COPY[locale].agentBubble.undoTitle}
            >
              <RotateCcw className="h-3 w-3" />
              {UI_COPY[locale].common.undo}
            </button>
            <button
              type="button"
              onClick={handleAcceptAgentReview}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-emerald-500"
              title={UI_COPY[locale].agentBubble.acceptTitle}
            >
              <Check className="h-3 w-3" />
              {UI_COPY[locale].common.confirm}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
