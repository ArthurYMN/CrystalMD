import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  protocol,
  shell,
} from 'electron';
import { installAppMenu } from './menu.js';
import { CrystalMcpServer } from './mcpServer.js';
import { generateMcpToken, StateStore } from './stateStore.js';
import { CrystalUpdater } from './updater.js';
import {
  createFolder,
  createNote,
  findBacklinks,
  isImageFilePath,
  isMarkdownFilePath,
  markSelfWrite,
  movePath,
  readDocument,
  renamePath,
  saveImageAsset,
  scanWorkspaceTree,
  searchWorkspace,
  statLocalPath,
  WorkspaceWatcher,
  writeDocument,
} from './workspace.js';
import type {
  McpConfigUpdateInput,
  MenuAction,
  PersistedAppState,
  ThemePreference,
} from '../shared/types.js';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'crystal-asset',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

let mainWindow: BrowserWindow | null = null;
let stateStore: StateStore;
let watcher: WorkspaceWatcher;
let updater: CrystalUpdater;
let mcpServer: CrystalMcpServer;
let startupUpdateTimer: ReturnType<typeof setTimeout> | null = null;
let activeWorkspaceRoot: string | null = null;
const authorizedRoots = new Set<string>();
const pendingOpenPaths: string[] = [];

function isPathInsideRoot(targetPath: string, rootDir: string): boolean {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedRoot = path.resolve(rootDir);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isAssetAuthorized(filePath: string): boolean {
  const resolved = path.resolve(filePath);
  if (!isImageFilePath(resolved)) return false;
  for (const root of authorizedRoots) {
    if (isPathInsideRoot(resolved, root)) return true;
  }
  return false;
}

async function authorizeMcpOpenPath(
  filePath: string
): Promise<{ ok: boolean; error?: string; resolvedPath?: string }> {
  if (!filePath || typeof filePath !== 'string') {
    return { ok: false, error: '缺少有效的 filePath 参数' };
  }
  const candidate = path.resolve(filePath);
  if (!isMarkdownFilePath(candidate)) {
    return { ok: false, error: '安全限制：MCP 仅允许打开 Markdown 文档（.md / .markdown / .mdown / .mkd / .mkdn）' };
  }
  let realTarget: string;
  try {
    realTarget = await fs.realpath(candidate);
  } catch {
    return { ok: false, error: `文件不存在或无法访问：${candidate}` };
  }
  if (!isMarkdownFilePath(realTarget)) {
    return { ok: false, error: '安全限制：符号链接目标不是合法的 Markdown 文档' };
  }
  const st = await fs.stat(realTarget);
  if (!st.isFile()) {
    return { ok: false, error: '目标路径不是普通文件' };
  }
  for (const root of authorizedRoots) {
    try {
      const realRoot = await fs.realpath(root);
      if (isPathInsideRoot(realTarget, realRoot)) {
        return { ok: true, resolvedPath: realTarget };
      }
    } catch {
      // ignore stale root
    }
  }
  return {
    ok: false,
    error: '安全限制：目标文件不在当前已授权工作区或已打开文件目录内，请先在 CrystalMD 中打开该目录或文件。',
  };
}

function authorizeFileDir(filePath: string): void {
  authorizedRoots.add(path.dirname(path.resolve(filePath)));
}

function extractPathsFromArgv(argv: string[]): string[] {
  const found: string[] = [];
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    try {
      const resolved = path.resolve(arg);
      if (!fsSync.existsSync(resolved)) continue;
      const st = fsSync.statSync(resolved);
      if (st.isDirectory() || (st.isFile() && isMarkdownFilePath(resolved))) {
        found.push(resolved);
      }
    } catch {
      // Ignore invalid CLI args
    }
  }
  return found;
}

function enqueueOpenPaths(paths: string[]): void {
  const unique = paths.map((p) => path.resolve(p)).filter(Boolean);
  if (unique.length === 0) return;
  for (const p of unique) {
    if (fsSync.existsSync(p)) {
      try {
        const st = fsSync.statSync(p);
        if (st.isDirectory()) authorizedRoots.add(p);
        else authorizeFileDir(p);
      } catch {
        // Ignore
      }
    }
  }
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('app:open-paths', unique);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  } else {
    for (const p of unique) {
      if (!pendingOpenPaths.includes(p)) pendingOpenPaths.push(p);
    }
  }
}

// Register macOS Finder open-file BEFORE whenReady() to catch cold-start double clicks
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  enqueueOpenPaths([filePath]);
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const incoming = extractPathsFromArgv(argv);
    if (incoming.length > 0) {
      enqueueOpenPaths(incoming);
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function createMainWindow(): Promise<void> {
  const savedBounds = stateStore.getWindowBounds();
  mainWindow = new BrowserWindow({
    width: savedBounds?.width ?? 1380,
    height: savedBounds?.height ?? 860,
    x: savedBounds?.x,
    y: savedBounds?.y,
    minWidth: 840,
    minHeight: 560,
    show: false,
    title: 'CrystalMD',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 12 } : undefined,
    webPreferences: {
      preload: fileURLToPath(new URL('../preload/index.mjs', import.meta.url)),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('close', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const bounds = mainWindow.getBounds();
    void stateStore.saveWindowBounds(bounds);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:|mailto:)/i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl && url.startsWith(devUrl)) return;
    if (url.startsWith('file://')) return;
    event.preventDefault();
    if (/^(https?:|mailto:)/i.test(url)) {
      void shell.openExternal(url);
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    await mainWindow.loadFile(fileURLToPath(new URL('../renderer/index.html', import.meta.url)));
  }
}

function sendMenuAction(action: MenuAction): void {
  mainWindow?.webContents.send('app:menu-action', action);
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:get-state', () => stateStore.getPublicState());

  ipcMain.handle('app:save-state', async (_event, patch: Partial<PersistedAppState>) => {
    const prevLocale = stateStore.getPublicState().locale;
    const saved = await stateStore.update(patch);
    if (saved.locale !== prevLocale) {
      installAppMenu(sendMenuAction, saved.locale);
    }
    return saved;
  });

  ipcMain.handle('state:remove-recent-workspace', (_event, rootPath: string) =>
    stateStore.removeRecentWorkspace(rootPath)
  );

  ipcMain.handle('state:clear-recent-workspaces', () => stateStore.clearRecentWorkspaces());

  ipcMain.handle('state:remove-recent-file', (_event, filePath: string) =>
    stateStore.removeRecentFile(filePath)
  );

  ipcMain.handle('state:clear-recent-files', () => stateStore.clearRecentFiles());

  ipcMain.handle('app:consume-pending-opens', () => {
    const copy = [...pendingOpenPaths];
    pendingOpenPaths.length = 0;
    return copy;
  });

  ipcMain.handle('app:set-theme-source', (_event, pref: ThemePreference) => {
    nativeTheme.themeSource = pref;
  });

  ipcMain.handle('dialog:open-file', async () => {
    const result = await dialog.showOpenDialog({
      title: '打开 Markdown 文件',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Markdown 文件', extensions: ['md', 'markdown', 'mdown', 'mkd', 'mkdn'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (result.canceled) return [];
    for (const p of result.filePaths) authorizeFileDir(p);
    return result.filePaths.map((p) => path.resolve(p));
  });

  ipcMain.handle('dialog:open-folder', async () => {
    const result = await dialog.showOpenDialog({
      title: '打开文件夹工作区',
      buttonLabel: '打开工作区',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const chosen = path.resolve(result.filePaths[0]);
    authorizedRoots.add(chosen);
    return chosen;
  });

  ipcMain.handle('dialog:save-as', async (_event, defaultPath?: string) => {
    const result = await dialog.showSaveDialog({
      title: '保存 Markdown 文件',
      defaultPath: defaultPath || '未命名笔记.md',
      filters: [{ name: 'Markdown 文件', extensions: ['md', 'markdown'] }],
    });
    if (result.canceled || !result.filePath) return null;
    authorizeFileDir(result.filePath);
    return path.resolve(result.filePath);
  });

  ipcMain.handle('workspace:open', async (_event, rootPath: string) => {
    const resolved = path.resolve(rootPath);
    activeWorkspaceRoot = resolved;
    authorizedRoots.add(resolved);
    const tree = await scanWorkspaceTree(resolved);
    watcher.watchWorkspace(resolved);
    await stateStore.recordRecentWorkspace(resolved);
    return tree;
  });

  ipcMain.handle('workspace:close', () => {
    activeWorkspaceRoot = null;
    watcher.closeWorkspace();
  });

  ipcMain.handle('workspace:scan', (_event, rootPath: string) => scanWorkspaceTree(rootPath));

  ipcMain.handle('workspace:search', (_event, rootPath: string, query: string) =>
    searchWorkspace(rootPath, query)
  );

  ipcMain.handle('workspace:backlinks', (_event, rootPath: string, targetPath: string) =>
    findBacklinks(rootPath, targetPath)
  );

  ipcMain.handle('fs:read-doc', async (_event, filePath: string) => {
    authorizeFileDir(filePath);
    const doc = await readDocument(filePath);
    await stateStore.recordRecentFile(doc.path);
    return doc;
  });

  ipcMain.handle('fs:write-doc', async (_event, filePath: string, content: string) => {
    authorizeFileDir(filePath);
    const res = await writeDocument(filePath, content);
    await stateStore.recordRecentFile(res.path);
    return res;
  });

  ipcMain.handle('fs:create-note', async (_event, parentDir: string, baseTitle?: string) => {
    const created = await createNote(parentDir, baseTitle);
    authorizeFileDir(created.path);
    await stateStore.recordRecentFile(created.path);
    return created;
  });

  ipcMain.handle('fs:create-folder', (_event, parentDir: string, baseName?: string) =>
    createFolder(parentDir, baseName)
  );

  ipcMain.handle('fs:rename', (_event, oldPath: string, newName: string) =>
    renamePath(oldPath, newName)
  );

  ipcMain.handle('fs:move', (_event, srcPath: string, destDir: string) =>
    movePath(srcPath, destDir)
  );

  ipcMain.handle('fs:trash', async (_event, targetPath: string) => {
    const resolved = path.resolve(targetPath);
    markSelfWrite(resolved);
    await shell.trashItem(resolved);
  });

  ipcMain.handle(
    'fs:save-image',
    (_event, docPath: string, fileName: string, mimeType: string, bytes: Uint8Array) => {
      authorizeFileDir(docPath);
      return saveImageAsset(docPath, fileName, mimeType, bytes);
    }
  );

  ipcMain.handle('fs:reveal-in-folder', (_event, targetPath: string) => {
    shell.showItemInFolder(path.resolve(targetPath));
  });

  ipcMain.handle('fs:stat-path', (_event, targetPath: string) => statLocalPath(targetPath));

  ipcMain.handle('fs:watch-standalone', (_event, filePath: string) => {
    authorizeFileDir(filePath);
    if (!activeWorkspaceRoot || !isPathInsideRoot(filePath, activeWorkspaceRoot)) {
      watcher.watchStandaloneFile(filePath);
    }
  });

  ipcMain.handle('export:html', async (_event, suggestedName: string, htmlContent: string) => {
    const result = await dialog.showSaveDialog({
      title: '导出为 HTML',
      defaultPath: `${suggestedName}.html`,
      filters: [{ name: 'HTML 网页', extensions: ['html', 'htm'] }],
    });
    if (result.canceled || !result.filePath) return null;
    await fs.writeFile(result.filePath, htmlContent, 'utf-8');
    return result.filePath;
  });

  ipcMain.handle('export:pdf', async (_event, suggestedName: string, htmlContent: string) => {
    const result = await dialog.showSaveDialog({
      title: '导出为 PDF',
      defaultPath: `${suggestedName}.pdf`,
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return null;

    const printWin = new BrowserWindow({
      show: false,
      width: 900,
      height: 1100,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    try {
      await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`);
      const pdfBytes = await printWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { top: 0.55, bottom: 0.55, left: 0.55, right: 0.55 },
      });
      await fs.writeFile(result.filePath, pdfBytes);
      return result.filePath;
    } finally {
      printWin.destroy();
    }
  });

  ipcMain.handle('shell:open-external', async (_event, url: string) => {
    if (!/^(https?:|mailto:)/i.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('updater:get-state', () => updater.getState());
  ipcMain.handle('updater:check', (_event, opts?: { manual?: boolean }) => updater.checkForUpdates(opts));
  ipcMain.handle('updater:download', () => updater.downloadUpdate());
  ipcMain.handle('updater:install', () => updater.installDownloadedUpdate());
  ipcMain.handle('updater:skip-version', async (_event, version: string | null) => {
    await stateStore.update({ skippedUpdateVersion: version });
  });

  ipcMain.handle('mcp:get-status', () => mcpServer.getStatus());
  ipcMain.handle('mcp:apply-config', async (_event, config: McpConfigUpdateInput) => {
    const saved = await stateStore.update({
      mcpEnabled: Boolean(config.enabled),
      mcpPort: config.port,
      mcpRequireToken: Boolean(config.requireToken),
    });
    return mcpServer.configure({
      enabled: saved.mcpEnabled,
      port: saved.mcpPort,
      requireToken: saved.mcpRequireToken,
      authToken: saved.mcpAuthToken,
    });
  });
  ipcMain.handle('mcp:regenerate-token', async () => {
    const nextToken = generateMcpToken();
    const saved = await stateStore.update({ mcpAuthToken: nextToken });
    const status = await mcpServer.configure({
      enabled: saved.mcpEnabled,
      port: saved.mcpPort,
      requireToken: saved.mcpRequireToken,
      authToken: saved.mcpAuthToken,
    });
    return { token: saved.mcpAuthToken, status };
  });
  ipcMain.on('mcp:response', (_event, resp) => {
    mcpServer.handleRendererResponse(resp);
  });
}

app.whenReady().then(async () => {
  app.setName('CrystalMD');
  stateStore = new StateStore(app.getPath('userData'));
  await stateStore.load();

  updater = new CrystalUpdater(stateStore, (status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:status', status);
    }
  });

  watcher = new WorkspaceWatcher((event) => {
    mainWindow?.webContents.send('fs:event', event);
  });

  const initialState = stateStore.getPublicState();
  mcpServer = new CrystalMcpServer(() => mainWindow, {
    enabled: initialState.mcpEnabled,
    port: initialState.mcpPort,
    requireToken: initialState.mcpRequireToken,
    authToken: initialState.mcpAuthToken,
    authorizeOpenPath: authorizeMcpOpenPath,
    onStatusChange: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('mcp:status', status);
      }
    },
  });

  protocol.handle('crystal-asset', async (request) => {
    try {
      const url = new URL(request.url);
      const rawPath = url.searchParams.get('path');
      if (!rawPath) return new Response('Bad Request', { status: 400 });
      const resolved = path.resolve(rawPath);
      if (!isAssetAuthorized(resolved)) {
        return new Response('Forbidden', { status: 403 });
      }
      return await net.fetch(pathToFileURL(resolved).toString(), { headers: request.headers });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });

  registerIpcHandlers();
  installAppMenu(sendMenuAction, initialState.locale);

  const startupArgs = extractPathsFromArgv(process.argv);
  if (startupArgs.length > 0) {
    enqueueOpenPaths(startupArgs);
  }

  await createMainWindow();
  await mcpServer.start();

  if (stateStore.getPublicState().autoCheckUpdates) {
    startupUpdateTimer = setTimeout(() => {
      startupUpdateTimer = null;
      void updater.checkForUpdates({ manual: false });
    }, 5000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (startupUpdateTimer) {
    clearTimeout(startupUpdateTimer);
    startupUpdateTimer = null;
  }
  watcher?.closeAll();
  void mcpServer?.stop();
});
