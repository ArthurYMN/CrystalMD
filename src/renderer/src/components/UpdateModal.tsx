import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { UI_COPY, type AppLocale } from '../../../shared/i18n.js';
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
  locale: AppLocale;
  updateState: UpdateStatusState | null;
  appVersion: string;
  customServerUrl: string;
  onClose: () => void;
  onCheckUpdates: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<{ ok: boolean; mode: 'relaunch' | 'opened-installer'; message: string }>;
  onSkipVersion: (version: string) => Promise<void>;
  onOpenUpdateSettings: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  locale,
  updateState,
  appVersion,
  customServerUrl,
  onClose,
  onCheckUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onSkipVersion,
  onOpenUpdateSettings,
}) => {
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setInstallMessage(null);
    setLocalError(null);
  }, [open]);

  const t = UI_COPY[locale].updateModal;
  const status = updateState?.status ?? 'idle';
  const manifest = updateState?.manifest ?? null;
  const asset = updateState?.selectedAsset ?? null;
  const progress = updateState?.downloadProgress ?? null;
  const displayVersion = updateState?.currentVersion || appVersion;
  const channelText =
    updateState?.serverChannelLabel || (customServerUrl ? t.customSource : t.officialSource);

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
      title={t.title}
      maxWidthClass="max-w-lg"
      error={localError || updateState?.error || null}
      onDismissError={() => setLocalError(null)}
    >
      <div className="space-y-3 text-xs">
        {/* Version & Channel Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5">
          <div>
            <div className="text-[11px] text-gray-500">{t.currentVersion}</div>
            <div className="font-mono text-sm font-bold text-gray-900">v{displayVersion}</div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-gray-500">{t.channelAndKey}</div>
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
            <span>{t.checking}</span>
          </div>
        )}

        {status === 'up-to-date' && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-emerald-800">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{t.upToDate}</span>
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
            {t.idleHint}
          </div>
        )}

        {(status === 'available' || status === 'downloading' || status === 'downloaded' || status === 'installing') &&
          manifest && (
            <div className="space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-blue-600" />
                  <span className="font-mono text-sm font-bold text-gray-900">
                    {t.newVersionPrefix}{manifest.version}
                  </span>
                  {manifest.mandatory && (
                    <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                      {t.mandatory}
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
                  {t.unsupportedPlatformPrefix}{window.crystalAPI.getPlatform()}{t.unsupportedPlatformSuffix}
                </div>
              )}

              {status === 'downloading' && progress && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[11px] text-blue-700">
                    <span>{t.downloading}</span>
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
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenUpdateSettings();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 font-medium text-gray-600 hover:bg-gray-50 hover:text-gray-900"
            >
              <Settings className="h-3.5 w-3.5" /> {t.openSettings}
            </button>
            {status === 'available' && manifest && !manifest.mandatory && (
              <button
                type="button"
                onClick={() => void onSkipVersion(manifest.version).then(onClose)}
                className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-600 hover:bg-gray-50"
              >
                {t.skipVersion}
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
              {t.checkNow}
            </button>

            {status === 'available' && asset && (
              <button
                type="button"
                onClick={() => void onDownloadUpdate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 py-1.5 font-medium text-white hover:bg-gray-800"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" /> {t.downloadNow}
              </button>
            )}

            {status === 'downloaded' && (
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 py-1.5 font-medium text-white hover:bg-gray-800"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> {t.installRestart}
              </button>
            )}
          </div>
        </div>
      </div>
    </NativeModal>
  );
};
