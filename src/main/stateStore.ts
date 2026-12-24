import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import type { PersistedAppState } from '../shared/types.js';
import { normalizeLocale } from '../shared/i18n.js';

export const DEFAULT_MCP_PORT = 47821;

export function generateMcpToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function sanitizeMcpPort(input: unknown, fallback = DEFAULT_MCP_PORT): number {
  const num = Number(input);
  if (Number.isInteger(num) && num >= 1024 && num <= 65535) return num;
  return fallback;
}

export interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

interface StoredSchema extends PersistedAppState {
  windowBounds?: WindowBounds;
}

function sanitizeCustomServerUrl(input: unknown): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
  } catch {
    // ignore malformed URL
  }
  return '';
}

const DEFAULT_STATE: StoredSchema = {
  lastWorkspacePath: null,
  recentWorkspaces: [],
  recentFiles: [],
  openTabPaths: [],
  activeTabPath: null,
  autoSave: true,
  defaultMode: 'wysiwyg',
  editorZoom: 100,
  showLineNumbers: true,
  customUpdateServerUrl: '',
  autoCheckUpdates: true,
  skippedUpdateVersion: null,
  customUpdatePublicKey: '',
  mcpEnabled: false,
  mcpPort: DEFAULT_MCP_PORT,
  mcpRequireToken: false,
  mcpAuthToken: '',
  locale: 'zh-CN',
};

export class StateStore {
  private filePath: string;
  private state: StoredSchema = { ...DEFAULT_STATE };

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'crystalmd-state.json');
  }

  async load(): Promise<PersistedAppState> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoredSchema> & { updateServerUrls?: unknown };
      const { updateServerUrls: _legacyUrls, ...parsedClean } = parsed;
      this.state = {
        ...DEFAULT_STATE,
        ...parsedClean,
        recentWorkspaces: Array.isArray(parsed.recentWorkspaces)
          ? parsed.recentWorkspaces.filter((p) => typeof p === 'string' && fsSync.existsSync(p)).slice(0, 10)
          : [],
        recentFiles: Array.isArray(parsed.recentFiles)
          ? parsed.recentFiles.filter((p) => typeof p === 'string' && fsSync.existsSync(p)).slice(0, 15)
          : [],
        openTabPaths: Array.isArray(parsed.openTabPaths)
          ? parsed.openTabPaths.filter((p) => typeof p === 'string' && fsSync.existsSync(p))
          : [],
      };
      if (this.state.lastWorkspacePath && !fsSync.existsSync(this.state.lastWorkspacePath)) {
        this.state.lastWorkspacePath = null;
      }
      if (this.state.activeTabPath && !fsSync.existsSync(this.state.activeTabPath)) {
        this.state.activeTabPath = this.state.openTabPaths[0] ?? null;
      }
      const rawZoom = parsed.editorZoom;
      this.state.editorZoom =
        typeof rawZoom === 'number' && Number.isFinite(rawZoom)
          ? Math.min(250, Math.max(50, Math.round(rawZoom)))
          : 100;
      this.state.showLineNumbers =
        typeof parsed.showLineNumbers === 'boolean' ? parsed.showLineNumbers : true;
      this.state.customUpdateServerUrl = sanitizeCustomServerUrl(parsed.customUpdateServerUrl);
      this.state.autoCheckUpdates =
        typeof parsed.autoCheckUpdates === 'boolean' ? parsed.autoCheckUpdates : true;
      this.state.skippedUpdateVersion =
        typeof parsed.skippedUpdateVersion === 'string' && parsed.skippedUpdateVersion.trim()
          ? parsed.skippedUpdateVersion.trim()
          : null;
      this.state.customUpdatePublicKey =
        typeof parsed.customUpdatePublicKey === 'string' ? parsed.customUpdatePublicKey : '';
      this.state.mcpEnabled = typeof parsed.mcpEnabled === 'boolean' ? parsed.mcpEnabled : false;
      this.state.mcpPort = sanitizeMcpPort(parsed.mcpPort, DEFAULT_MCP_PORT);
      this.state.mcpRequireToken =
        typeof parsed.mcpRequireToken === 'boolean' ? parsed.mcpRequireToken : false;
      this.state.mcpAuthToken =
        typeof parsed.mcpAuthToken === 'string' && parsed.mcpAuthToken.trim().length >= 16
          ? parsed.mcpAuthToken.trim()
          : generateMcpToken();
      this.state.locale = normalizeLocale(parsed.locale);
    } catch {
      this.state = { ...DEFAULT_STATE, mcpAuthToken: generateMcpToken() };
    }
    return this.getPublicState();
  }

  getPublicState(): PersistedAppState {
    const { windowBounds: _wb, ...rest } = this.state;
    return { ...rest };
  }

  getWindowBounds(): WindowBounds | undefined {
    return this.state.windowBounds;
  }

  async saveWindowBounds(bounds: WindowBounds): Promise<void> {
    this.state.windowBounds = bounds;
    await this.flush();
  }

  async update(patch: Partial<PersistedAppState>): Promise<PersistedAppState> {
    this.state = {
      ...this.state,
      ...patch,
      recentWorkspaces: patch.recentWorkspaces
        ? Array.from(new Set(patch.recentWorkspaces)).slice(0, 10)
        : this.state.recentWorkspaces,
      recentFiles: patch.recentFiles
        ? Array.from(new Set(patch.recentFiles)).slice(0, 15)
        : this.state.recentFiles,
      customUpdateServerUrl:
        patch.customUpdateServerUrl !== undefined
          ? sanitizeCustomServerUrl(patch.customUpdateServerUrl)
          : this.state.customUpdateServerUrl,
      mcpPort:
        patch.mcpPort !== undefined ? sanitizeMcpPort(patch.mcpPort, this.state.mcpPort) : this.state.mcpPort,
      mcpAuthToken:
        typeof patch.mcpAuthToken === 'string' && patch.mcpAuthToken.trim().length >= 16
          ? patch.mcpAuthToken.trim()
          : this.state.mcpAuthToken || generateMcpToken(),
      locale: patch.locale !== undefined ? normalizeLocale(patch.locale) : this.state.locale,
    };
    await this.flush();
    return this.getPublicState();
  }

  async recordRecentWorkspace(rootPath: string): Promise<void> {
    const normalized = path.resolve(rootPath);
    const next = [normalized, ...this.state.recentWorkspaces.filter((p) => p !== normalized)].slice(0, 10);
    await this.update({ lastWorkspacePath: normalized, recentWorkspaces: next });
  }

  async recordRecentFile(filePath: string): Promise<void> {
    const normalized = path.resolve(filePath);
    const next = [normalized, ...this.state.recentFiles.filter((p) => p !== normalized)].slice(0, 15);
    await this.update({ recentFiles: next });
  }

  async removeRecentWorkspace(rootPath: string): Promise<PersistedAppState> {
    const normalized = path.resolve(rootPath);
    const nextWorkspaces = this.state.recentWorkspaces.filter((p) => p !== normalized && p !== rootPath);
    const nextLast =
      this.state.lastWorkspacePath === normalized || this.state.lastWorkspacePath === rootPath
        ? null
        : this.state.lastWorkspacePath;
    return this.update({ lastWorkspacePath: nextLast, recentWorkspaces: nextWorkspaces });
  }

  async clearRecentWorkspaces(): Promise<PersistedAppState> {
    return this.update({ lastWorkspacePath: null, recentWorkspaces: [] });
  }

  async removeRecentFile(filePath: string): Promise<PersistedAppState> {
    const normalized = path.resolve(filePath);
    const nextFiles = this.state.recentFiles.filter((p) => p !== normalized && p !== filePath);
    return this.update({ recentFiles: nextFiles });
  }

  async clearRecentFiles(): Promise<PersistedAppState> {
    return this.update({ recentFiles: [] });
  }

  private async flush(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(this.state, null, 2), 'utf-8');
  }
}
