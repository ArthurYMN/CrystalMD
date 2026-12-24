import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  AppLocale,
  EditorViewMode,
  McpConfigUpdateInput,
  McpServerStatus,
  ThemePreference,
  UpdateStatusState,
} from '../../../shared/types.js';
import { formatDateTime } from '../utils/datetime.js';
import { NativeModal } from './NativeModal.js';

export type SettingsTab = 'general' | 'mcp' | 'updates';

interface SettingsModalProps {
  open: boolean;
  initialTab: SettingsTab;
  locale: AppLocale;
  themePref: ThemePreference;
  defaultMode: EditorViewMode;
  autoSave: boolean;
  showLineNumbers: boolean;
  editorZoom: number;
  recentWorkspacesCount: number;
  recentFilesCount: number;
  mcpStatus: McpServerStatus | null;
  mcpEnabled: boolean;
  mcpPort: number;
  mcpRequireToken: boolean;
  mcpAuthToken: string;
  appVersion: string;
  updateState: UpdateStatusState | null;
  customServerUrl: string;
  autoCheckUpdates: boolean;
  customPublicKey: string;
  onClose: () => void;
  onChangeLocale: (locale: AppLocale) => Promise<void>;
  onChangeTheme: (pref: ThemePreference) => void;
  onSaveGeneralSettings: (patch: {
    defaultMode?: EditorViewMode;
    autoSave?: boolean;
    showLineNumbers?: boolean;
    editorZoom?: number;
  }) => Promise<void>;
  onClearRecentWorkspaces: () => Promise<void>;
  onClearRecentFiles: () => Promise<void>;
  onApplyMcpConfig: (config: McpConfigUpdateInput) => Promise<McpServerStatus>;
  onRegenerateMcpToken: () => Promise<{ token: string; status: McpServerStatus }>;
  onSaveUpdateSettings: (patch: {
    customUpdateServerUrl: string;
    autoCheckUpdates: boolean;
    customUpdatePublicKey: string;
  }) => Promise<void>;
  onCheckUpdatesNow: () => Promise<void>;
  onOpenHelpSection: (section: 'mcp' | 'security' | 'quickstart') => void;
}

function CopyCodeBlock({
  title,
  hint,
  code,
  copyKey,
  copiedKey,
  copyLabel,
  copiedLabel,
  onCopy,
}: {
  title: string;
  hint?: string;
  code: string;
  copyKey: string;
  copiedKey: string | null;
  copyLabel: string;
  copiedLabel: string;
  onCopy: (key: string, text: string) => void;
}) {
  const isCopied = copiedKey === copyKey;
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
      <div className="flex items-center justify-between gap-2 border-b border-gray-200 bg-white px-3 py-1.5">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-gray-800">{title}</div>
          {hint && <div className="text-[10px] text-gray-500">{hint}</div>}
        </div>
        <button
          type="button"
          onClick={() => onCopy(copyKey, code)}
          className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-medium transition ${
            isCopied
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100'
          }`}
        >
          {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {isCopied ? copiedLabel : copyLabel}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2 font-mono text-[10.5px] leading-relaxed text-gray-800 select-text">
        {code}
      </pre>
    </div>
  );
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab,
  locale,
  themePref,
  defaultMode,
  autoSave,
  showLineNumbers,
  editorZoom,
  recentWorkspacesCount,
  recentFilesCount,
  mcpStatus,
  mcpEnabled,
  mcpPort,
  mcpRequireToken,
  mcpAuthToken,
  appVersion,
  updateState,
  customServerUrl,
  autoCheckUpdates,
  customPublicKey,
  onClose,
  onChangeLocale,
  onChangeTheme,
  onSaveGeneralSettings,
  onClearRecentWorkspaces,
  onClearRecentFiles,
  onApplyMcpConfig,
  onRegenerateMcpToken,
  onSaveUpdateSettings,
  onCheckUpdatesNow,
  onOpenHelpSection,
}) => {
  const isEn = locale === 'en';
  const copyLabel = isEn ? 'Copy' : '复制';
  const copiedLabel = isEn ? 'Copied' : '已复制';

  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [localError, setLocalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [portInput, setPortInput] = useState(String(mcpPort));
  const [showToken, setShowToken] = useState(false);
  const [mcpBusy, setMcpBusy] = useState(false);

  const [autoCheckInput, setAutoCheckInput] = useState(autoCheckUpdates);
  const [customUrlInput, setCustomUrlInput] = useState(customServerUrl);
  const [pubKeyInput, setPubKeyInput] = useState(customPublicKey);
  const [savingUpdates, setSavingUpdates] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setLocalError(null);
    setNotice(null);
    setCopiedKey(null);
    setPortInput(String(mcpPort));
    setAutoCheckInput(autoCheckUpdates);
    setCustomUrlInput(customServerUrl);
    setPubKeyInput(customPublicKey);
  }, [open, initialTab, mcpPort, autoCheckUpdates, customServerUrl, customPublicKey]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 2600);
  };

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    });
  };

  const activePort = mcpStatus?.port ?? mcpPort;
  const mcpUrl = mcpStatus?.url || `http://127.0.0.1:${activePort}/mcp`;
  const healthUrl = `http://127.0.0.1:${activePort}/health`;
  const isRunning = Boolean(mcpStatus?.running);

  const antigravitySnippet = JSON.stringify(
    {
      mcpServers: {
        crystalmd: {
          url: mcpUrl,
        },
      },
    },
    null,
    2
  );

  const codexTomlSnippet = mcpRequireToken
    ? `[mcp_servers.crystalmd]\nurl = "${mcpUrl}"\nbearer_token_env_var = "CRYSTALMD_MCP_TOKEN"`
    : `[mcp_servers.crystalmd]\nurl = "${mcpUrl}"`;

  const codexCliSnippet = mcpRequireToken
    ? `export CRYSTALMD_MCP_TOKEN="${mcpAuthToken}"\ncodex mcp add crystalmd --url ${mcpUrl} --bearer-token-env-var CRYSTALMD_MCP_TOKEN`
    : `codex mcp add crystalmd --url ${mcpUrl}`;

  const healthCurlSnippet = `curl ${healthUrl}`;

  const handleToggleMcp = async (nextEnabled: boolean) => {
    setLocalError(null);
    const parsedPort = Number(portInput);
    const safePort =
      Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535
        ? parsedPort
        : mcpPort;
    setMcpBusy(true);
    try {
      const next = await onApplyMcpConfig({
        enabled: nextEnabled,
        port: safePort,
        requireToken: mcpRequireToken,
      });
      if (next.error) {
        setLocalError(next.error);
      } else {
        showNotice(
          next.running
            ? isEn
              ? `MCP server started: ${next.url}`
              : `MCP 服务已启动：${next.url}`
            : isEn
              ? 'MCP server stopped'
              : 'MCP 服务已关闭'
        );
      }
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setMcpBusy(false);
    }
  };

  const handleApplyMcpPort = async () => {
    setLocalError(null);
    const parsedPort = Number(portInput);
    if (!Number.isInteger(parsedPort) || parsedPort < 1024 || parsedPort > 65535) {
      setLocalError(isEn ? 'Port must be an integer between 1024 and 65535' : '端口必须是 1024–65535 之间的整数');
      return;
    }
    setMcpBusy(true);
    try {
      const next = await onApplyMcpConfig({
        enabled: mcpEnabled,
        port: parsedPort,
        requireToken: mcpRequireToken,
      });
      if (next.error) {
        setLocalError(next.error);
      } else {
        showNotice(isEn ? `Applied port ${next.port}` : `已应用端口 ${next.port}`);
      }
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setMcpBusy(false);
    }
  };

  const handleToggleRequireToken = async (nextRequire: boolean) => {
    setLocalError(null);
    setMcpBusy(true);
    try {
      await onApplyMcpConfig({
        enabled: mcpEnabled,
        port: activePort,
        requireToken: nextRequire,
      });
      showNotice(
        nextRequire
          ? isEn
            ? 'Bearer Token authentication enabled'
            : '已启用 Bearer Token 鉴权'
          : isEn
            ? 'Bearer Token disabled (loopback & Origin checks remain active)'
            : '已关闭 Bearer Token 鉴权（仍保留本机回环与 Origin 校验）'
      );
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setMcpBusy(false);
    }
  };

  const handleRegenerateToken = async () => {
    setLocalError(null);
    setMcpBusy(true);
    try {
      await onRegenerateMcpToken();
      setShowToken(true);
      showNotice(
        isEn
          ? 'Token regenerated. Please update your agent environment variable.'
          : '已重新生成 MCP Bearer Token，请同步更新 Agent 客户端环境变量'
      );
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setMcpBusy(false);
    }
  };

  const handleSaveUpdates = async (e: React.FormEvent, checkAfter: boolean) => {
    e.preventDefault();
    setLocalError(null);
    const cleanedUrl = customUrlInput.trim().replace(/\/+$/, '');
    if (cleanedUrl) {
      try {
        const parsed = new URL(cleanedUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          setLocalError(isEn ? 'Update URL must start with http:// or https://' : '更新源地址必须以 http:// 或 https:// 开头');
          return;
        }
      } catch {
        setLocalError(isEn ? 'Invalid custom update URL format' : '自定义更新源地址格式无效');
        return;
      }
    }
    setSavingUpdates(true);
    try {
      await onSaveUpdateSettings({
        customUpdateServerUrl: cleanedUrl,
        autoCheckUpdates: autoCheckInput,
        customUpdatePublicKey: pubKeyInput.trim(),
      });
      showNotice(isEn ? 'Update settings saved' : '更新设置已保存');
      if (checkAfter) {
        onClose();
        await onCheckUpdatesNow();
      }
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setSavingUpdates(false);
    }
  };

  const navItems: Array<{ id: SettingsTab; label: string; icon: React.ReactNode; badge?: React.ReactNode }> = [
    {
      id: 'general',
      label: isEn ? 'General & Editor' : '通用与编辑器',
      icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
    },
    {
      id: 'mcp',
      label: isEn ? 'MCP & Agent' : 'MCP 与 Agent',
      icon: <Sparkles className="h-3.5 w-3.5" />,
      badge: (
        <span
          className={`h-1.5 w-1.5 rounded-full ${isRunning ? 'bg-emerald-500' : 'bg-gray-300'}`}
          title={isRunning ? (isEn ? 'MCP running' : 'MCP 运行中') : isEn ? 'MCP stopped' : 'MCP 未开启'}
        />
      ),
    },
    {
      id: 'updates',
      label: isEn ? 'Updates & Security' : '更新与安全',
      icon: <ShieldCheck className="h-3.5 w-3.5" />,
    },
  ];

  const zoomPresets = [80, 90, 100, 110, 120, 140, 160];

  return (
    <NativeModal
      open={open}
      onClose={onClose}
      title={isEn ? 'Settings' : '设置'}
      maxWidthClass="max-w-3xl"
      error={localError || mcpStatus?.error || null}
      onDismissError={() => setLocalError(null)}
    >
      <div className="flex min-h-[440px] flex-col gap-4 text-xs sm:flex-row">
        {/* Left Navigation */}
        <aside className="flex shrink-0 flex-row gap-1 overflow-x-auto border-b border-gray-200 pb-2 sm:w-44 sm:flex-col sm:border-b-0 sm:border-r sm:pb-0 sm:pr-3">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setLocalError(null);
                }}
                className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium whitespace-nowrap transition ${
                  active
                    ? 'bg-gray-900 text-white'
                    : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge}
              </button>
            );
          })}

          <div className="mt-auto hidden pt-4 sm:block">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenHelpSection(tab === 'mcp' ? 'mcp' : tab === 'updates' ? 'security' : 'quickstart');
              }}
              className="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-[11px] font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900"
            >
              <BookOpen className="h-3.5 w-3.5" />
              {isEn ? 'Help Manual' : '打开帮助手册'}
            </button>
          </div>
        </aside>

        {/* Right Content */}
        <div className="max-h-[68vh] min-w-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {notice && (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* TAB 1: General & Editor */}
          {tab === 'general' && (
            <div className="space-y-4">
              {/* Language */}
              <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
                <div className="inline-flex items-center gap-1.5 font-semibold text-gray-800">
                  <Globe className="h-3.5 w-3.5 text-gray-500" />
                  {isEn ? 'Interface Language / 界面语言' : '界面语言 / Language'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'zh-CN', label: '简体中文' },
                      { id: 'en', label: 'English' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        void onChangeLocale(opt.id).then(() =>
                          showNotice(opt.id === 'en' ? 'Switched to English' : '已切换为简体中文')
                        );
                      }}
                      className={`inline-flex items-center justify-center rounded-lg border px-3 py-2 text-xs font-medium transition ${
                        locale === opt.id
                          ? 'border-gray-900 bg-gray-900 text-white'
                          : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-[10.5px] text-gray-500">
                  {isEn
                    ? 'Applies immediately to menus, title bar, welcome screen, settings, help manual, and update dialogs.'
                    : '立即生效于原生菜单栏、标题栏、欢迎页、设置页、帮助手册与更新弹窗。'}
                </p>
              </div>

              {/* Theme */}
              <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
                <div className="font-semibold text-gray-800">{isEn ? 'Appearance Theme' : '外观主题'}</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'system', label: isEn ? 'System' : '跟随系统', icon: <Monitor className="h-3.5 w-3.5" /> },
                      { id: 'light', label: isEn ? 'Light' : '浅色模式', icon: <Sun className="h-3.5 w-3.5" /> },
                      { id: 'dark', label: isEn ? 'Dark' : '深色模式', icon: <Moon className="h-3.5 w-3.5" /> },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeTheme(opt.id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                        themePref === opt.id
                          ? 'border-gray-900 bg-gray-900 text-white'
                          : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      {opt.icon}
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Editor Preferences */}
              <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
                <div className="font-semibold text-gray-800">{isEn ? 'Editor Preferences' : '编辑器偏好'}</div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-gray-800">{isEn ? 'Default View Mode' : '默认视图模式'}</div>
                    <div className="text-[11px] text-gray-500">
                      {isEn ? 'Initial editing mode when opening CrystalMD' : '启动或新建会话时的默认编辑模式'}
                    </div>
                  </div>
                  <select
                    value={defaultMode}
                    onChange={(e) => {
                      const next = e.target.value as EditorViewMode;
                      void onSaveGeneralSettings({ defaultMode: next });
                      showNotice(isEn ? 'Default view mode saved' : '默认视图模式已保存');
                    }}
                    className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                  >
                    <option value="wysiwyg">{isEn ? 'WYSIWYG' : '所见即所得（WYSIWYG）'}</option>
                    <option value="split">{isEn ? 'Split Live Source' : '分屏实时源码（Split）'}</option>
                    <option value="preview">{isEn ? 'Read-only Preview' : '只读预览（Preview）'}</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-3">
                  <div>
                    <div className="font-medium text-gray-800">{isEn ? 'Default Zoom' : '默认显示缩放'}</div>
                    <div className="text-[11px] text-gray-500">
                      {isEn ? 'Also adjustable with pinch or Cmd/Ctrl + Wheel' : '支持双指捏合或 Cmd/Ctrl + 滚轮随时调整'}
                    </div>
                  </div>
                  <select
                    value={zoomPresets.includes(editorZoom) ? editorZoom : String(editorZoom)}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      void onSaveGeneralSettings({ editorZoom: val });
                    }}
                    className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 font-mono text-xs text-gray-900"
                  >
                    {!zoomPresets.includes(editorZoom) && (
                      <option value={editorZoom}>{editorZoom}%</option>
                    )}
                    {zoomPresets.map((z) => (
                      <option key={z} value={z}>
                        {z}%
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-gray-200 pt-3">
                  <div>
                    <div className="font-medium text-gray-800">{isEn ? 'Auto Save' : '自动保存'}</div>
                    <div className="text-[11px] text-gray-500">
                      {isEn ? 'Automatically write changes to disk after pausing' : '编辑停顿后自动写入磁盘，减少意外丢失'}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoSave}
                    onChange={(e) => {
                      void onSaveGeneralSettings({ autoSave: e.target.checked });
                    }}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-gray-200 pt-3">
                  <div>
                    <div className="font-medium text-gray-800">{isEn ? 'Show Line Numbers in Source Mode' : '源码模式显示行号'}</div>
                    <div className="text-[11px] text-gray-500">
                      {isEn ? 'Display line gutter in Split live source editor' : '在 Split 分屏源码编辑器左侧显示行号槽'}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={showLineNumbers}
                    onChange={(e) => {
                      void onSaveGeneralSettings({ showLineNumbers: e.target.checked });
                    }}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                </label>
              </div>

              {/* Recent Records */}
              <div className="space-y-2.5 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
                <div className="font-semibold text-gray-800">{isEn ? 'Recent History' : '最近记录清理'}</div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-gray-600">
                    {isEn ? `Recent folders (${recentWorkspacesCount})` : `最近工作区（${recentWorkspacesCount} 个）`}
                  </span>
                  <button
                    type="button"
                    disabled={recentWorkspacesCount === 0}
                    onClick={() =>
                      void onClearRecentWorkspaces().then(() =>
                        showNotice(isEn ? 'Cleared recent folders' : '已清空最近工作区列表')
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-100 disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" /> {isEn ? 'Clear' : '清空'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-gray-600">
                    {isEn ? `Recent files (${recentFilesCount})` : `最近打开文件（${recentFilesCount} 个）`}
                  </span>
                  <button
                    type="button"
                    disabled={recentFilesCount === 0}
                    onClick={() =>
                      void onClearRecentFiles().then(() =>
                        showNotice(isEn ? 'Cleared recent files' : '已清空最近文件列表')
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-100 disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" /> {isEn ? 'Clear' : '清空'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: MCP & Agent */}
          {tab === 'mcp' && (
            <div className="space-y-4">
              <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-gray-900">
                        {isEn ? 'Local MCP Control Interface' : '本地 MCP 控制接口'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isRunning ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${isRunning ? 'bg-emerald-500' : 'bg-gray-400'}`}
                        />
                        {isRunning ? (isEn ? 'Running' : '运行中') : isEn ? 'Off' : '已关闭'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-gray-500">
                      {isEn
                        ? 'Expose a local Streamable HTTP endpoint so Codex, Antigravity, and other agents can inspect selections and propose highlighted in-place edits.'
                        : '通过本地 Streamable HTTP 让 Codex、Antigravity 等 Agent 读取选区、原位改写并高亮冒泡确认。'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={mcpEnabled}
                    disabled={mcpBusy}
                    onClick={() => void handleToggleMcp(!mcpEnabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition disabled:opacity-50 ${
                      mcpEnabled ? 'bg-emerald-600' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                        mcpEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-[11px]">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-gray-500">{isEn ? 'Endpoint' : '端点'}</span>
                    <code className="truncate font-mono font-semibold text-gray-900 select-text">{mcpUrl}</code>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy('endpoint', mcpUrl)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10.5px] font-medium text-gray-700 hover:bg-gray-100"
                  >
                    {copiedKey === 'endpoint' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                    {copiedKey === 'endpoint' ? copiedLabel : isEn ? 'Copy URL' : '复制地址'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-gray-500">
                  <span>
                    {isEn ? 'Tool calls: ' : '累计工具调用：'}
                    <strong className="font-mono text-gray-700">{mcpStatus?.requestCount ?? 0}</strong>
                  </span>
                  <span>
                    {isEn ? 'Last call: ' : '最近调用：'}
                    {mcpStatus?.lastToolName ? (
                      <span className="font-mono text-gray-700">
                        {mcpStatus.lastToolName}
                        {mcpStatus.lastRequestAt
                          ? ` · ${formatDateTime(Date.parse(mcpStatus.lastRequestAt) || 0)}`
                          : ''}
                      </span>
                    ) : isEn ? (
                      'None'
                    ) : (
                      '暂无'
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-3">
                  <div>
                    <div className="font-medium text-gray-800">
                      {isEn ? 'Port (127.0.0.1 loopback only)' : '监听端口（仅限 127.0.0.1）'}
                    </div>
                    <div className="text-[10.5px] text-gray-500">
                      {isEn ? 'Range 1024–65535, default 47821' : '范围 1024–65535，默认 47821；冲突时可更换'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1024}
                      max={65535}
                      value={portInput}
                      onChange={(e) => setPortInput(e.target.value)}
                      className="w-24 rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-mono text-xs text-gray-900"
                    />
                    <button
                      type="button"
                      disabled={mcpBusy}
                      onClick={() => void handleApplyMcpPort()}
                      className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                    >
                      {isEn ? 'Apply Port' : '应用端口'}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 border-t border-gray-200 pt-3">
                  <label className="flex cursor-pointer items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-gray-800">
                        {isEn ? 'Require Bearer Token Authentication' : '启用 Bearer Token 鉴权（增强保护）'}
                      </div>
                      <div className="text-[10.5px] text-gray-500">
                        {isEn
                          ? 'When enabled, /mcp requires an Authorization header. Leave off for Antigravity native HTTP configs (loopback + Origin guards stay active).'
                          : '开启后 `/mcp` 必须携带 Authorization 头；接入 Antigravity 原生 HTTP 配置时建议保持关闭（仍受本机回环 + Host/Origin 校验保护）。'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      disabled={mcpBusy}
                      checked={mcpRequireToken}
                      onChange={(e) => void handleToggleRequireToken(e.target.checked)}
                      className="h-4 w-4 shrink-0 rounded border-gray-300"
                    />
                  </label>

                  {mcpRequireToken && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2">
                      <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                      <code className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-amber-900 select-text">
                        {showToken ? mcpAuthToken : '••••••••••••••••••••••••••••'}
                      </code>
                      <button
                        type="button"
                        onClick={() => setShowToken((v) => !v)}
                        className="rounded border border-amber-200 bg-white p-1 text-amber-800 hover:bg-amber-100"
                        title={showToken ? (isEn ? 'Hide token' : '隐藏 Token') : isEn ? 'Show token' : '显示 Token'}
                      >
                        {showToken ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy('token', mcpAuthToken)}
                        className="inline-flex items-center gap-1 rounded border border-amber-200 bg-white px-2 py-1 text-[10.5px] font-medium text-amber-800 hover:bg-amber-100"
                      >
                        {copiedKey === 'token' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedKey === 'token' ? copiedLabel : copyLabel}
                      </button>
                      <button
                        type="button"
                        disabled={mcpBusy}
                        onClick={() => void handleRegenerateToken()}
                        className="inline-flex items-center gap-1 rounded border border-amber-200 bg-white px-2 py-1 text-[10.5px] font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3 w-3" /> {isEn ? 'Rotate' : '重置'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Copyable Agent Config Snippets */}
              <div className="space-y-2.5">
                <div className="font-semibold text-gray-800">
                  {isEn ? 'Quick Agent Integration (enable switch above first)' : '一键接入配置（先开启上方开关）'}
                </div>

                <CopyCodeBlock
                  title="Antigravity (~/.gemini/config/mcp_config.json)"
                  hint={
                    mcpRequireToken
                      ? isEn
                        ? 'Note: Antigravity HTTP config does not send custom headers; disable Token auth to connect directly.'
                        : '提示：当前已开启 Token 鉴权，Antigravity 原生 HTTP 配置暂不支持 Header，建议关闭 Token 后使用'
                      : isEn
                        ? 'Merge this block into mcpServers in mcp_config.json'
                        : '将下面片段合并到 mcp_config.json 的 mcpServers 字段中'
                  }
                  code={antigravitySnippet}
                  copyKey="antigravity"
                  copiedKey={copiedKey}
                  copyLabel={copyLabel}
                  copiedLabel={copiedLabel}
                  onCopy={handleCopy}
                />

                <CopyCodeBlock
                  title="OpenAI Codex (~/.codex/config.toml)"
                  hint={
                    mcpRequireToken
                      ? isEn
                        ? 'Export CRYSTALMD_MCP_TOKEN in your shell before running Codex.'
                        : '请先在终端环境变量中设置 CRYSTALMD_MCP_TOKEN'
                      : isEn
                        ? 'Add to ~/.codex/config.toml or project .codex/config.toml'
                        : '复制到 ~/.codex/config.toml 或项目 .codex/config.toml'
                  }
                  code={codexTomlSnippet}
                  copyKey="codex-toml"
                  copiedKey={copiedKey}
                  copyLabel={copyLabel}
                  copiedLabel={copiedLabel}
                  onCopy={handleCopy}
                />

                <CopyCodeBlock
                  title={isEn ? 'OpenAI Codex CLI (One-line Setup)' : 'OpenAI Codex CLI（终端一键添加）'}
                  code={codexCliSnippet}
                  copyKey="codex-cli"
                  copiedKey={copiedKey}
                  copyLabel={copyLabel}
                  copiedLabel={copiedLabel}
                  onCopy={handleCopy}
                />

                <CopyCodeBlock
                  title={isEn ? 'Health Check Command' : '健康检查命令（确认服务已启动）'}
                  code={healthCurlSnippet}
                  copyKey="health"
                  copiedKey={copiedKey}
                  copyLabel={copyLabel}
                  copiedLabel={copiedLabel}
                  onCopy={handleCopy}
                />
              </div>

              {/* Exposed Tools */}
              <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
                <div className="font-semibold text-gray-800">
                  {isEn
                    ? 'Exposed Tools (5 live editor primitives — zero redundant FS wrappers)'
                    : '已开放工具（仅 5 个现场态原语，不重复包装文件系统）'}
                </div>
                <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                  {(isEn
                    ? [
                        ['get_editor_context', 'Inspect active tab, mode, selection, surrounding context & outline'],
                        ['replace_selection', 'Replace selection with expectedSelection snapshot guard & highlight bubble'],
                        ['insert_at_cursor', 'Insert Markdown at cursor or end with highlight bubble'],
                        ['open_and_focus', 'Open authorized workspace Markdown file & jump to line/heading'],
                        ['editor_control', 'undo / redo / save / set_mode (wysiwyg / split / preview)'],
                      ]
                    : [
                        ['get_editor_context', '读取激活标签、模式、选中文本、前后上下文、大纲标题'],
                        ['replace_selection', '原位替换选中文本（带 expectedSelection 快照锁）并高亮确认'],
                        ['insert_at_cursor', '在光标处或文档末尾插入 Markdown 并高亮确认'],
                        ['open_and_focus', '打开已授权目录内的 Markdown 文件并跳转行/标题'],
                        ['editor_control', 'undo / redo / save / set_mode（wysiwyg / split / preview）'],
                      ]
                  ).map(([name, desc]) => (
                    <div key={name} className="flex flex-wrap items-baseline gap-2">
                      <code className="shrink-0 rounded border border-gray-200 bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-gray-900">
                        {name}
                      </code>
                      <span className="text-gray-600">{desc}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Security Boundaries */}
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {isEn ? 'Security & Boundary Guardrails (Enforced)' : '安全与边界红线（已落地）'}
                </div>
                <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-emerald-900/90">
                  {isEn ? (
                    <>
                      <li><strong>Off by default</strong>: MCP starts disabled and can be stopped anytime.</li>
                      <li><strong>Loopback only</strong>: Binds strictly to <code>127.0.0.1</code> and rejects invalid <code>Host</code> / <code>Origin</code> / <code>Sec-Fetch-Site: cross-site</code> headers.</li>
                      <li><strong>Workspace isolation</strong>: <code>open_and_focus</code> verifies <code>fs.realpath</code> and Markdown extensions to block symlink or traversal escapes.</li>
                      <li><strong>Snapshot & review</strong>: <code>expectedSelection</code> prevents stale overwrites; every edit highlights changes with Accept / Undo controls.</li>
                      <li><strong>Payload & auth limits</strong>: 1 MB request cap, constant-time <code>timingSafeEqual</code> token verification, and zero token exposure on <code>/health</code>.</li>
                    </>
                  ) : (
                    <>
                      <li><strong>默认关闭、用户可控</strong>：新装默认关闭 MCP，开启后随时可一键关停。</li>
                      <li><strong>仅限本机回环</strong>：严格监听 <code>127.0.0.1</code>（绝不监听 <code>0.0.0.0</code>），拒绝非法 <code>Host</code> / <code>Origin</code> 及浏览器跨站请求（<code>Sec-Fetch-Site: cross-site</code>）。</li>
                      <li><strong>目录隔离与防逃逸</strong>：<code>open_and_focus</code> 强制校验 <code>fs.realpath</code> 与 Markdown 扩展名，禁止通过符号链接或绝对路径越权打开未授权目录文件。</li>
                      <li><strong>防误覆盖与可回滚</strong>：支持 <code>expectedSelection</code> 快照锁防止选区漂移；每次改写均高亮显示并弹出浮窗供用户确认保留或一键撤销还原。</li>
                      <li><strong>负载与鉴权保护</strong>：单次请求体上限 1 MB，可选 Bearer Token 采用恒定时间比较（<code>timingSafeEqual</code>），<code>/health</code> 永不泄露 Token。</li>
                    </>
                  )}
                </ul>
              </div>
            </div>
          )}

          {/* TAB 3: Updates & Security */}
          {tab === 'updates' && (
            <form onSubmit={(e) => void handleSaveUpdates(e, true)} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50/70 px-3.5 py-2.5">
                <div>
                  <div className="text-[11px] text-gray-500">{isEn ? 'Current Version' : '当前客户端版本'}</div>
                  <div className="font-mono text-sm font-bold text-gray-900">
                    v{updateState?.currentVersion || appVersion}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-gray-500">
                    {isEn ? 'Channel / Ed25519 Fingerprint' : '更新通道 / Ed25519 指纹'}
                  </div>
                  <div className="font-mono text-[11px] text-gray-700">
                    {updateState?.serverChannelLabel ||
                      (customServerUrl
                        ? isEn
                          ? 'Custom Update Source'
                          : '自定义更新源'
                        : isEn
                          ? 'Official Update Service'
                          : '官方更新服务')}
                    {updateState?.keyFingerprint ? ` · ${updateState.keyFingerprint}` : ''}
                  </div>
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50/70 px-3.5 py-3">
                <div>
                  <div className="font-medium text-gray-800">
                    {isEn ? 'Check for updates on startup' : '启动时自动检查更新'}
                  </div>
                  <div className="text-[11px] text-gray-500">
                    {isEn
                      ? 'Silently checks for new releases without restarting automatically'
                      : '仅在发现新版本时静默提示，不会未经允许自动重启'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoCheckInput}
                  onChange={(e) => setAutoCheckInput(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300"
                />
              </label>

              <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 font-semibold text-gray-800">
                    <Server className="h-3.5 w-3.5 text-gray-500" />
                    {isEn ? 'Custom Update Server URL (Optional)' : '自定义更新源地址（可选）'}
                  </label>
                  {(customUrlInput || pubKeyInput) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomUrlInput('');
                        setPubKeyInput('');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" /> {isEn ? 'Reset to default' : '恢复官方默认'}
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={customUrlInput}
                  onChange={(e) => setCustomUrlInput(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Leave blank for official server (or https://updates.example.com)'
                      : '留空即使用官方内置更新服务（或输入 https://updates.example.com）'
                  }
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 font-mono text-[11px] text-gray-900"
                />

                <div className="border-t border-gray-200 pt-3">
                  <label className="mb-1.5 inline-flex items-center gap-1.5 font-semibold text-gray-800">
                    <KeyRound className="h-3.5 w-3.5 text-gray-500" />
                    {isEn ? 'Custom Ed25519 Public Key (Optional)' : '自定义 Ed25519 验签公钥（可选）'}
                  </label>
                  <textarea
                    rows={4}
                    value={pubKeyInput}
                    onChange={(e) => setPubKeyInput(e.target.value)}
                    placeholder="-----BEGIN PUBLIC KEY-----&#10;...&#10;-----END PUBLIC KEY-----"
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 font-mono text-[10.5px] text-gray-800"
                  />
                  <p className="mt-1 text-[10.5px] text-gray-500">
                    {isEn
                      ? 'Every update package is verified with SHA-512 and Ed25519 signatures. Leave blank to trust the official key.'
                      : '所有更新包下载后均会校验 SHA-512 与 Ed25519 数字签名，防止被篡改或中间人替换。留空即使用官方内置公钥。'}
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingUpdates}
                  onClick={(e) => void handleSaveUpdates(e, false)}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                >
                  {isEn ? 'Save Only' : '仅保存设置'}
                </button>
                <button
                  type="submit"
                  disabled={savingUpdates}
                  className="rounded-lg bg-gray-900 px-3.5 py-1.5 font-medium text-white hover:bg-gray-800 disabled:opacity-50"
                >
                  {savingUpdates
                    ? isEn
                      ? 'Saving...'
                      : '保存中...'
                    : isEn
                      ? 'Save & Check Updates'
                      : '保存并检查更新'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </NativeModal>
  );
};
