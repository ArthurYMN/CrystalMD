import { contextBridge, ipcRenderer, webFrame, webUtils, type IpcRendererEvent } from 'electron';
import type {
  CrystalAPI,
  ExternalFileChangeEvent,
  McpConfigUpdateInput,
  McpRequestMessage,
  McpResponseMessage,
  McpServerStatus,
  MenuAction,
  PersistedAppState,
  ThemePreference,
  UpdateStatusState,
} from '../shared/types.js';

// Disable Chromium browser-wide visual pinch-zoom so trackpad pinch only scales editor preview
webFrame.setVisualZoomLevelLimits(1, 1);

const api: CrystalAPI = {
  getState: () => ipcRenderer.invoke('app:get-state'),
  saveState: (patch: Partial<PersistedAppState>) => ipcRenderer.invoke('app:save-state', patch),
  removeRecentWorkspace: (rootPath: string) => ipcRenderer.invoke('state:remove-recent-workspace', rootPath),
  clearRecentWorkspaces: () => ipcRenderer.invoke('state:clear-recent-workspaces'),
  removeRecentFile: (filePath: string) => ipcRenderer.invoke('state:remove-recent-file', filePath),
  clearRecentFiles: () => ipcRenderer.invoke('state:clear-recent-files'),
  consumePendingOpens: () => ipcRenderer.invoke('app:consume-pending-opens'),
  getPlatform: () => process.platform,
  setThemeSource: (pref: ThemePreference) => ipcRenderer.invoke('app:set-theme-source', pref),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),

  openFileDialog: () => ipcRenderer.invoke('dialog:open-file'),
  openFolderDialog: () => ipcRenderer.invoke('dialog:open-folder'),
  saveAsDialog: (defaultPath?: string) => ipcRenderer.invoke('dialog:save-as', defaultPath),

  openWorkspace: (rootPath: string) => ipcRenderer.invoke('workspace:open', rootPath),
  closeWorkspace: () => ipcRenderer.invoke('workspace:close'),
  scanWorkspace: (rootPath: string) => ipcRenderer.invoke('workspace:scan', rootPath),
  searchWorkspace: (rootPath: string, query: string) => ipcRenderer.invoke('workspace:search', rootPath, query),
  findBacklinks: (rootPath: string, targetPath: string) => ipcRenderer.invoke('workspace:backlinks', rootPath, targetPath),

  readDoc: (filePath: string) => ipcRenderer.invoke('fs:read-doc', filePath),
  writeDoc: (filePath: string, content: string) => ipcRenderer.invoke('fs:write-doc', filePath, content),
  createNote: (parentDir: string, baseTitle?: string) => ipcRenderer.invoke('fs:create-note', parentDir, baseTitle),
  createFolder: (parentDir: string, baseName?: string) => ipcRenderer.invoke('fs:create-folder', parentDir, baseName),
  renamePath: (oldPath: string, newName: string) => ipcRenderer.invoke('fs:rename', oldPath, newName),
  movePath: (srcPath: string, destDir: string) => ipcRenderer.invoke('fs:move', srcPath, destDir),
  trashPath: (targetPath: string) => ipcRenderer.invoke('fs:trash', targetPath),
  saveImageAsset: (docPath: string, fileName: string, mimeType: string, bytes: Uint8Array) =>
    ipcRenderer.invoke('fs:save-image', docPath, fileName, mimeType, bytes),
  revealInFolder: (targetPath: string) => ipcRenderer.invoke('fs:reveal-in-folder', targetPath),
  statPath: (targetPath: string) => ipcRenderer.invoke('fs:stat-path', targetPath),
  watchStandaloneFile: (filePath: string) => ipcRenderer.invoke('fs:watch-standalone', filePath),

  exportHtml: (suggestedName: string, htmlContent: string) =>
    ipcRenderer.invoke('export:html', suggestedName, htmlContent),
  exportPdf: (suggestedName: string, htmlContent: string) =>
    ipcRenderer.invoke('export:pdf', suggestedName, htmlContent),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),

  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  getUpdateState: () => ipcRenderer.invoke('updater:get-state'),
  checkForUpdates: (opts?: { manual?: boolean }) => ipcRenderer.invoke('updater:check', opts),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installDownloadedUpdate: () => ipcRenderer.invoke('updater:install'),
  skipUpdateVersion: (version: string | null) => ipcRenderer.invoke('updater:skip-version', version),

  getMcpStatus: () => ipcRenderer.invoke('mcp:get-status'),
  applyMcpConfig: (config: McpConfigUpdateInput) => ipcRenderer.invoke('mcp:apply-config', config),
  regenerateMcpToken: () => ipcRenderer.invoke('mcp:regenerate-token'),
  onMcpRequest: (callback) => {
    const listener = (_event: IpcRendererEvent, req: McpRequestMessage) => callback(req);
    ipcRenderer.on('mcp:request', listener);
    return () => ipcRenderer.removeListener('mcp:request', listener);
  },
  onMcpStatus: (callback) => {
    const listener = (_event: IpcRendererEvent, status: McpServerStatus) => callback(status);
    ipcRenderer.on('mcp:status', listener);
    return () => ipcRenderer.removeListener('mcp:status', listener);
  },
  sendMcpResponse: (resp: McpResponseMessage) => {
    ipcRenderer.send('mcp:response', resp);
  },

  onOpenPaths: (callback) => {
    const listener = (_event: IpcRendererEvent, paths: string[]) => callback(paths);
    ipcRenderer.on('app:open-paths', listener);
    return () => ipcRenderer.removeListener('app:open-paths', listener);
  },
  onMenuAction: (callback) => {
    const listener = (_event: IpcRendererEvent, action: MenuAction) => callback(action);
    ipcRenderer.on('app:menu-action', listener);
    return () => ipcRenderer.removeListener('app:menu-action', listener);
  },
  onFsEvent: (callback) => {
    const listener = (_event: IpcRendererEvent, event: ExternalFileChangeEvent) => callback(event);
    ipcRenderer.on('fs:event', listener);
    return () => ipcRenderer.removeListener('fs:event', listener);
  },
  onUpdateStatus: (callback) => {
    const listener = (_event: IpcRendererEvent, state: UpdateStatusState) => callback(state);
    ipcRenderer.on('updater:status', listener);
    return () => ipcRenderer.removeListener('updater:status', listener);
  },
};

contextBridge.exposeInMainWorld('crystalAPI', api);
