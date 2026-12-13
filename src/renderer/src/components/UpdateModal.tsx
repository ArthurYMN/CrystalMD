import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { UpdateStatusState } from '../../../shared/types.js';
import { formatDateTime } from '../utils/datetime.js';
import { NativeModal } from './NativeModal.js';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

interface UpdateModalProps {
  open: boolean;
  initialTab: 'status' | 'settings';
  updateState: UpdateStatusState | null;
  appVersion: string;
  customServerUrl: string;
  autoCheckUpdates: boolean;
  customPublicKey: string;
  onClose: () => void;
  onCheckUpdates: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<{ ok: boolean; mode: 'relaunch' | 'opened-installer'; message: string }>;
  onSkipVersion: (version: string) => Promise<void>;
  onSaveSettings: (patch: {
    customUpdateServerUrl: string;
    autoCheckUpdates: boolean;
    customUpdatePublicKey: string;
  }) => Promise<void>;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  initialTab,
  updateState,
  appVersion,
  customServerUrl,
  autoCheckUpdates,
  customPublicKey,
  onClose,
  onCheckUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onSkipVersion,
  onSaveSettings,
}) => {
  const [tab, setTab] = useState<'status' | 'settings'>(initialTab);
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [autoCheck, setAutoCheck] = useState(true);
  const [pubKeyInput, setPubKeyInput] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setCustomUrlInput(customServerUrl);
    setAutoCheck(autoCheckUpdates);
    setPubKeyInput(customPublicKey);
    setInstallMessage(null);
    setLocalError(null);
  }, [open, initialTab, customServerUrl, autoCheckUpdates, customPublicKey]);

  const status = updateState?.status ?? 'idle';
  const manifest = updateState?.manifest ?? null;
  const asset = updateState?.selectedAsset ?? null;
  const progress = updateState?.downloadProgress ?? null;
  const displayVersion = updateState?.currentVersion || appVersion;
  const channelText =
    updateState?.serverChannelLabel || (customServerUrl ? '自定义更新源' : '官方更新服务');

  async function handleSaveSettingsSubmit(e: React.FormEvent, checkAfterSave: boolean) {
    e.preventDefault();
    setLocalError(null);
    const cleanedUrl = customUrlInput.trim().replace(/\/+$/, '');
    if (cleanedUrl) {
      try {
        const parsed = new URL(cleanedUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          setLocalError('更新源地址必须以 http:// 或 https:// 开头');
          return;
        }
      } catch {
        setLocalError('自定义更新源地址格式无效');
        return;
      }
    }

    setSavingSettings(true);
    try {
      await onSaveSettings({
        customUpdateServerUrl: cleanedUrl,
        autoCheckUpdates: autoCheck,
        customUpdatePublicKey: pubKeyInput.trim(),
      });
      if (checkAfterSave) {
        setTab('status');
        await onCheckUpdates();
      }
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleInstallClick() {
    setLocalError(null);
    setInstallMessage(null);
    try {
      const res = await onInstallUpdate();
      setInstallMessage(res.message);
    } catch (err) {
      setLocalError((err as Error).message);
    }
  }

  return (
    <NativeModal
      open={open}
      onClose={onClose}
      title="软件更新"
      maxWidthClass="max-w-lg"
      error={localError || updateState?.error || null}
      onDismissError={() => setLocalError(null)}
    >
      <div className="space-y-4 text-xs">
        {/* Tabs */}
        <div className="flex items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1">
          <button
            type="button"
            onClick={() => setTab('status')}
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === 'status' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            版本检查与更新
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === 'settings' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            更新偏好设置
          </button>
        </div>

        {tab === 'status' ? (
          <div className="space-y-3">
            {/* Version & Channel Summary */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5">
              <div>
                <div className="text-[11px] text-gray-500">当前客户端版本</div>
                <div className="font-mono text-sm font-bold text-gray-900">v{displayVersion}</div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-gray-500">更新通道 / 签名指纹</div>
                <div className="font-mono text-[11px] text-gray-700">
                  {channelText}
                  {updateState?.keyFingerprint ? ` · ${updateState.keyFingerprint}` : ''}
                </div>
              </div>
            </div>

            {installMessage && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {installMessage}
              </div>
            )}

            {/* Status Panel */}
            {status === 'checking' && (
              <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-blue-700">
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>正在检测最新版本...</span>
              </div>
            )}

            {status === 'up-to-date' && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-emerald-800">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>当前已是最新版本</span>
                </div>
                {updateState?.checkedAt && (
                  <span className="font-mono text-[10px] opacity-80">
                    {formatDateTime(Date.parse(updateState.checkedAt) || 0)}
                  </span>
                )}
              </div>
            )}

            {status === 'idle' && (
              <div className="rounded-xl border border-gray-200 bg-white px-3.5 py-3 text-gray-600">
                点击下方「检查更新」即可核对最新版本（内置 Ed25519 数字签名与 SHA-512 完整性校验）。
              </div>
            )}

            {(status === 'available' || status === 'downloading' || status === 'downloaded' || status === 'installing') &&
              manifest && (
                <div className="space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/70 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-blue-600" />
                      <span className="font-mono text-sm font-bold text-gray-900">
                        发现新版本 v{manifest.version}
                      </span>
                      {manifest.mandatory && (
                        <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                          建议立即更新
                        </span>
                      )}
                    </div>
                    {manifest.publishedAt && (
                      <span className="text-[10px] text-gray-500">
                        {formatDateTime(Date.parse(manifest.publishedAt) || 0)}
                      </span>
                    )}
                  </div>

                  {manifest.releaseNotes && (
                    <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-gray-200 bg-white p-2.5 font-sans text-xs leading-relaxed text-gray-700">
                      {manifest.releaseNotes}
                    </pre>
                  )}

                  {asset ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-600">
                      <span className="truncate font-mono">{asset.filename}</span>
                      <span className="shrink-0 font-mono">
                        {formatBytes(asset.sizeBytes)} · SHA-512 {asset.sha512.slice(0, 10)}…
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                      暂未发布适配当前系统平台（{window.crystalAPI.getPlatform()}）的安装包。
                    </div>
                  )}

                  {status === 'downloading' && progress && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between font-mono text-[11px] text-blue-700">
                        <span>正在下载并校验 SHA-512...</span>
                        <span>
                          {progress.percent}% · {formatBytes(progress.downloadedBytes)} /{' '}
                          {formatBytes(progress.totalBytes)}
                          {progress.bytesPerSecond > 0 ? ` (${formatBytes(progress.bytesPerSecond)}/s)` : ''}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
                        <div
                          className="h-full rounded-full bg-blue-600 transition-all duration-150"
                          style={{ width: `${progress.percent}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

            {/* Footer Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                {status === 'available' && manifest && !manifest.mandatory && (
                  <button
                    type="button"
                    onClick={() => void onSkipVersion(manifest.version).then(onClose)}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-600 hover:bg-gray-50"
                  >
                    跳过此版本
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={status === 'checking' || status === 'downloading' || status === 'installing'}
                  onClick={() => void onCheckUpdates()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${status === 'checking' ? 'animate-spin' : ''}`} />
                  检查更新
                </button>

                {status === 'available' && asset && (
                  <button
                    type="button"
                    onClick={() => void onDownloadUpdate()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 py-1.5 font-medium text-white hover:bg-gray-800"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" /> 下载更新
                  </button>
                )}

                {status === 'downloaded' && (
                  <button
                    type="button"
                    onClick={() => void handleInstallClick()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 py-1.5 font-medium text-white hover:bg-gray-800"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> 立即安装并重启
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSaveSettingsSubmit(e, true)} className="space-y-3">
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
              <input
                type="checkbox"
                checked={autoCheck}
                onChange={(e) => setAutoCheck(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <span>每次启动 CrystalMD 时自动静默检查更新</span>
            </label>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="inline-flex items-center gap-1 font-medium text-gray-700">
                  <Server className="h-3.5 w-3.5 text-gray-500" /> 自定义更新源地址（可选）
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
                    <RotateCcw className="h-3 w-3" /> 恢复官方默认
                  </button>
                )}
              </div>
              <input
                type="url"
                value={customUrlInput}
                onChange={(e) => setCustomUrlInput(e.target.value)}
                placeholder="留空即自动连接官方更新服务（或输入 https://updates.example.com）"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-[11px] text-gray-900"
              />
              <p className="mt-1 text-[11px] text-gray-400">
                正常使用无需填写，留空即可安全使用官方内置更新服务。仅企业私有镜像部署时填写自定义域名。
              </p>
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 font-medium text-gray-700">
                <KeyRound className="h-3.5 w-3.5 text-gray-500" /> 自定义 Ed25519 验签公钥（可选，留空即使用官方内置公钥）
              </label>
              <textarea
                rows={3}
                value={pubKeyInput}
                onChange={(e) => setPubKeyInput(e.target.value)}
                placeholder="-----BEGIN PUBLIC KEY-----&#10;...&#10;-----END PUBLIC KEY-----"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-[10px] text-gray-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingSettings}
                onClick={(e) => void handleSaveSettingsSubmit(e, false)}
                className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                仅保存设置
              </button>
              <button
                type="submit"
                disabled={savingSettings}
                className="rounded-lg bg-gray-900 px-3.5 py-1.5 font-medium text-white hover:bg-gray-800 disabled:opacity-50"
              >
                {savingSettings ? '保存中...' : '保存并检查更新'}
              </button>
            </div>
          </form>
        )}
      </div>
    </NativeModal>
  );
};
