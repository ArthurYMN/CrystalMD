import type { AppLocale } from './i18n.js';

export type { AppLocale };
export type EditorViewMode = 'wysiwyg' | 'split' | 'preview';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface LocalFolder {
  id: string;
  path: string;
  relativePath: string;
  name: string;
  parentPath: string | null;
}

export interface LocalDoc {
  id: string;
  path: string;
  relativePath: string;
  title: string;
  fileName: string;
  folderPath: string | null;
  mtimeMs: number;
  size: number;
}

export interface WorkspaceTree {
  rootPath: string;
  rootName: string;
  folders: LocalFolder[];
  docs: LocalDoc[];
}

export interface ReadDocResult {
  path: string;
  title: string;
  fileName: string;
  content: string;
  mtimeMs: number;
  size: number;
}

export interface WriteDocResult {
  path: string;
  mtimeMs: number;
  size: number;
}

export interface SaveImageResult {
  relativePath: string;
  absolutePath: string;
  fileName: string;
  deduplicated: boolean;
}

export interface BacklinkItem {
  sourcePath: string;
  sourceTitle: string;
  sourceRelativePath: string;
  excerpt: string;
}

export interface SearchResultItem {
  path: string;
  title: string;
  relativePath: string;
  matchLine?: string;
  lineNumber?: number;
}

export interface PersistedAppState {
  lastWorkspacePath: string | null;
  recentWorkspaces: string[];
  recentFiles: string[];
  openTabPaths: string[];
  activeTabPath: string | null;
  autoSave: boolean;
  defaultMode: EditorViewMode;
  editorZoom: number;
  showLineNumbers: boolean;
  customUpdateServerUrl: string;
  autoCheckUpdates: boolean;
  skippedUpdateVersion: string | null;
  customUpdatePublicKey: string;
  mcpEnabled: boolean;
  mcpPort: number;
  mcpRequireToken: boolean;
  mcpAuthToken: string;
  locale: AppLocale;
}

export interface UpdateAssetInfo {
  id: string;
  platform: string;
  packageType: string;
  filename: string;
  sizeBytes: number;
  sha512: string;
  downloadPath: string;
}

export interface UpdateManifest {
  app: string;
  version: string;
  channel: string;
  releaseNotes: string;
  mandatory: boolean;
  minSupportedVersion: string;
  publishedAt: string;
  assets: UpdateAssetInfo[];
}

export interface UpdateDownloadProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
}

export type UpdateStatusKind =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export interface UpdateStatusState {
  status: UpdateStatusKind;
  currentVersion: string;
  checkedAt: string | null;
  serverChannelLabel: string | null;
  manifest: UpdateManifest | null;
  selectedAsset: UpdateAssetInfo | null;
  downloadProgress: UpdateDownloadProgress | null;
  downloadedFilePath: string | null;
  error: string | null;
  keyFingerprint: string;
  manual: boolean;
}

export type MenuAction =
  | 'new-note'
  | 'open-file'
  | 'open-folder'
  | 'save'
  | 'save-as'
  | 'close-tab'
  | 'undo'
  | 'redo'
  | 'export-html'
  | 'export-pdf'
  | 'toggle-tree'
  | 'toggle-outline'
  | 'toggle-inspector'
  | 'toggle-fullscreen'
  | 'toggle-line-numbers'
  | 'quick-open'
  | 'quick-search'
  | 'mode-wysiwyg'
  | 'mode-split'
  | 'mode-preview'
  | 'toggle-theme'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'check-updates'
  | 'update-settings'
  | 'open-settings'
  | 'open-mcp-settings'
  | 'open-help';

export type ExternalFileChangeEvent =
  | { type: 'tree-changed' }
  | { type: 'file-changed'; path: string; mtimeMs: number }
  | { type: 'file-deleted'; path: string };

export interface PathStatResult {
  exists: boolean;
  isDirectory: boolean;
  isFile: boolean;
  isMarkdown: boolean;
}

export type McpToolName =
  | 'get_editor_context'
  | 'replace_selection'
  | 'insert_at_cursor'
  | 'open_and_focus'
  | 'editor_control';

export interface McpRequestMessage {
  id: string;
  tool: McpToolName;
  args: Record<string, unknown>;
}

export interface McpResponseMessage {
  id: string;
  ok: boolean;
  data?: unknown;
  error?: string;
}

export interface McpServerStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  url: string | null;
  requireToken: boolean;
  error: string | null;
  requestCount: number;
  lastToolName: McpToolName | null;
  lastRequestAt: string | null;
}

export interface McpConfigUpdateInput {
  enabled: boolean;
  port: number;
  requireToken: boolean;
}

export interface EditorSelectionSnapshot {
  tabId: string | null;
  filePath: string | null;
  title: string;
  mode: EditorViewMode;
  dirty: boolean;
  selectedText: string;
  hasSelection: boolean;
  from: number;
  to: number;
  cursorLine?: number;
  contextBefore: string;
  contextAfter: string;
  openTabs: Array<{
    tabId: string;
    filePath: string | null;
    title: string;
    dirty: boolean;
    active: boolean;
  }>;
  headings: Array<{
    index: number;
    level: number;
    text: string;
    lineNumber: number;
  }>;
}

export interface AgentEditReviewState {
  id: string;
  tabId: string;
  mode: EditorViewMode;
  action: 'replace_selection' | 'insert_at_cursor';
  summary: string;
  oldText: string;
  newText: string;
  prevContent: string;
  prevSelectionFrom?: number;
  prevSelectionTo?: number;
  createdAt: number;
}

export interface CrystalAPI {
  // App & state
  getState: () => Promise<PersistedAppState>;
  saveState: (patch: Partial<PersistedAppState>) => Promise<PersistedAppState>;
  removeRecentWorkspace: (rootPath: string) => Promise<PersistedAppState>;
  clearRecentWorkspaces: () => Promise<PersistedAppState>;
  removeRecentFile: (filePath: string) => Promise<PersistedAppState>;
  clearRecentFiles: () => Promise<PersistedAppState>;
  consumePendingOpens: () => Promise<string[]>;
  getPlatform: () => NodeJS.Platform;
  setThemeSource: (pref: ThemePreference) => Promise<void>;
  getPathForFile: (file: File) => string;

  // Dialogs
  openFileDialog: () => Promise<string[]>;
  openFolderDialog: () => Promise<string | null>;
  saveAsDialog: (defaultPath?: string) => Promise<string | null>;

  // Workspace
  openWorkspace: (rootPath: string) => Promise<WorkspaceTree>;
  closeWorkspace: () => Promise<void>;
  scanWorkspace: (rootPath: string) => Promise<WorkspaceTree>;
  searchWorkspace: (rootPath: string, query: string) => Promise<SearchResultItem[]>;
  findBacklinks: (rootPath: string, targetPath: string) => Promise<BacklinkItem[]>;

  // Filesystem
  readDoc: (filePath: string) => Promise<ReadDocResult>;
  writeDoc: (filePath: string, content: string) => Promise<WriteDocResult>;
  createNote: (parentDir: string, baseTitle?: string) => Promise<LocalDoc>;
  createFolder: (parentDir: string, baseName?: string) => Promise<LocalFolder>;
  renamePath: (oldPath: string, newName: string) => Promise<{ oldPath: string; newPath: string }>;
  movePath: (srcPath: string, destDir: string) => Promise<{ oldPath: string; newPath: string }>;
  trashPath: (targetPath: string) => Promise<void>;
  saveImageAsset: (
    docPath: string,
    fileName: string,
    mimeType: string,
    bytes: Uint8Array
  ) => Promise<SaveImageResult>;
  revealInFolder: (targetPath: string) => Promise<void>;
  statPath: (targetPath: string) => Promise<PathStatResult>;
  watchStandaloneFile: (filePath: string) => Promise<void>;

  // Export & external shell
  exportHtml: (suggestedName: string, htmlContent: string) => Promise<string | null>;
  exportPdf: (suggestedName: string, htmlContent: string) => Promise<string | null>;
  openExternal: (url: string) => Promise<boolean>;

  // Updates
  getAppVersion: () => Promise<string>;
  getUpdateState: () => Promise<UpdateStatusState>;
  checkForUpdates: (opts?: { manual?: boolean }) => Promise<UpdateStatusState>;
  downloadUpdate: () => Promise<UpdateStatusState>;
  installDownloadedUpdate: () => Promise<{ ok: boolean; mode: 'relaunch' | 'opened-installer'; message: string }>;
  skipUpdateVersion: (version: string | null) => Promise<void>;

  // MCP local server bridge
  getMcpStatus: () => Promise<McpServerStatus>;
  applyMcpConfig: (config: McpConfigUpdateInput) => Promise<McpServerStatus>;
  regenerateMcpToken: () => Promise<{ token: string; status: McpServerStatus }>;
  onMcpRequest: (callback: (req: McpRequestMessage) => void) => () => void;
  onMcpStatus: (callback: (status: McpServerStatus) => void) => () => void;
  sendMcpResponse: (resp: McpResponseMessage) => void;

  // Main -> Renderer push events
  onOpenPaths: (callback: (paths: string[]) => void) => () => void;
  onMenuAction: (callback: (action: MenuAction) => void) => () => void;
  onFsEvent: (callback: (event: ExternalFileChangeEvent) => void) => () => void;
  onUpdateStatus: (callback: (state: UpdateStatusState) => void) => () => void;
}
