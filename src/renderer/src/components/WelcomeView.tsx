import React from 'react';
import { Clock, FilePlus, FileText, FolderOpen, Trash2, X } from 'lucide-react';
import { UI_COPY, type AppLocale } from '../../../shared/i18n.js';
import { formatShortcut } from '../utils/shortcuts.js';
import { BrandMark } from './BrandLogo.js';
import { FloatingTooltip } from './FloatingTooltip.js';

interface WelcomeViewProps {
  isMac: boolean;
  locale: AppLocale;
  recentWorkspaces: string[];
  recentFiles: string[];
  onNewNote: () => void;
  onOpenFile: () => void;
  onOpenFolder: () => void;
  onSelectWorkspace: (rootPath: string) => void;
  onSelectFile: (filePath: string) => void;
  onRemoveRecentWorkspace: (rootPath: string) => void;
  onClearRecentWorkspaces: () => void;
  onRemoveRecentFile: (filePath: string) => void;
  onClearRecentFiles: () => void;
}

function handleCardPointerMove(e: React.MouseEvent<HTMLButtonElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
}

export const WelcomeView: React.FC<WelcomeViewProps> = ({
  isMac,
  locale,
  recentWorkspaces,
  recentFiles,
  onNewNote,
  onOpenFile,
  onOpenFolder,
  onSelectWorkspace,
  onSelectFile,
  onRemoveRecentWorkspace,
  onClearRecentWorkspaces,
  onRemoveRecentFile,
  onClearRecentFiles,
}) => {
  const t = UI_COPY[locale].welcome;
  const tc = UI_COPY[locale].common;
  return (
    <div className="crystal-welcome-stage relative flex min-h-0 flex-1 flex-col overflow-hidden bg-white">
      {/* Subtle architectural dot-grid & prism ambient field (clipped inside outer stage) */}
      <div className="crystal-grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="crystal-aurora-halo pointer-events-none absolute inset-0" aria-hidden="true" />

      <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto p-8">
        <div className="mx-auto my-auto w-full max-w-2xl space-y-8">
        {/* Mysterious Orbital Crystal Prism Centerpiece */}
        <div className="flex flex-col items-center text-center">
          <div className="crystal-stagger-1 relative mb-4 flex h-28 w-28 items-center justify-center">
            <svg
              viewBox="0 0 120 120"
              className="crystal-orbit-slow pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              <circle
                cx="60"
                cy="60"
                r="54"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.75"
                strokeDasharray="3 6"
                className="text-zinc-400/45"
              />
              <circle cx="60" cy="6" r="2" className="fill-indigo-400/80" />
              <circle cx="114" cy="60" r="1.4" className="fill-zinc-400/70" />
            </svg>

            <svg
              viewBox="0 0 120 120"
              className="crystal-orbit-reverse pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              <circle
                cx="60"
                cy="60"
                r="41"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.75"
                strokeDasharray="16 8 2 8"
                className="text-indigo-400/35"
              />
              <circle cx="24.5" cy="80.5" r="1.6" className="fill-indigo-300/75" />
            </svg>

            <div className="crystal-float relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-zinc-200/80 bg-white/80 shadow-sm backdrop-blur-sm dark:border-zinc-700/70 dark:bg-zinc-900/80">
              <BrandMark size={44} />
              <span className="crystal-sheen pointer-events-none absolute inset-y-0 -left-full w-1/2" aria-hidden="true" />
            </div>
          </div>

          <h1 className="crystal-stagger-2 text-2xl font-bold tracking-tight text-gray-900">CrystalMD</h1>
          <p className="crystal-stagger-2 mt-1.5 text-xs tracking-wide text-gray-500">
            {t.tagline}
          </p>
        </div>

        {/* Monochrome Specular Action Cards */}
        <div className="crystal-stagger-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={onNewNote}
            onMouseMove={handleCardPointerMove}
            className="crystal-action-card group relative flex flex-col items-start gap-2.5 overflow-hidden rounded-xl border border-gray-200 bg-white/90 p-4 text-left backdrop-blur-xs transition hover:border-gray-300"
          >
            <div className="flex w-full items-center justify-between">
              <FilePlus className="h-4 w-4 text-gray-600 transition group-hover:text-gray-900" />
              <kbd className="rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] text-gray-400">
                {formatShortcut(isMac, 'Mod+N')}
              </kbd>
            </div>
            <div>
              <div className="text-xs font-semibold text-gray-900">{t.newNoteTitle}</div>
              <div className="mt-0.5 text-[11px] text-gray-500">{t.newNoteSub}</div>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenFile}
            onMouseMove={handleCardPointerMove}
            className="crystal-action-card group relative flex flex-col items-start gap-2.5 overflow-hidden rounded-xl border border-gray-200 bg-white/90 p-4 text-left backdrop-blur-xs transition hover:border-gray-300"
          >
            <div className="flex w-full items-center justify-between">
              <FileText className="h-4 w-4 text-gray-600 transition group-hover:text-gray-900" />
              <kbd className="rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] text-gray-400">
                {formatShortcut(isMac, 'Mod+O')}
              </kbd>
            </div>
            <div>
              <div className="text-xs font-semibold text-gray-900">{t.openFileTitle}</div>
              <div className="mt-0.5 text-[11px] text-gray-500">{t.openFileSub}</div>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenFolder}
            onMouseMove={handleCardPointerMove}
            className="crystal-action-card group relative flex flex-col items-start gap-2.5 overflow-hidden rounded-xl border border-gray-200 bg-white/90 p-4 text-left backdrop-blur-xs transition hover:border-gray-300"
          >
            <div className="flex w-full items-center justify-between">
              <FolderOpen className="h-4 w-4 text-gray-600 transition group-hover:text-gray-900" />
              <kbd className="rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] text-gray-400">
                {formatShortcut(isMac, 'Mod+Shift+O')}
              </kbd>
            </div>
            <div>
              <div className="text-xs font-semibold text-gray-900">{t.openFolderTitle}</div>
              <div className="mt-0.5 text-[11px] text-gray-500">{t.openFolderSub}</div>
            </div>
          </button>
        </div>

        {/* Recent History Lists with Individual Delete & Clear All */}
        <div className="crystal-stagger-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-gray-200 bg-white/90 p-4 backdrop-blur-xs">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-800">
                <Clock className="h-3.5 w-3.5 text-gray-500" /> {t.recentFolders}
              </div>
              {recentWorkspaces.length > 0 && (
                <FloatingTooltip label={t.clearAllFoldersTip} placement="top">
                  <button
                    type="button"
                    onClick={onClearRecentWorkspaces}
                    aria-label={t.clearAllFoldersTip}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  >
                    <Trash2 className="h-3 w-3" /> {tc.clear}
                  </button>
                </FloatingTooltip>
              )}
            </div>
            <div className="space-y-1">
              {recentWorkspaces.slice(0, 6).map((ws) => (
                <div
                  key={ws}
                  className="group flex items-center gap-1 rounded-lg px-2 py-1.5 transition hover:bg-gray-50"
                >
                  <button
                    type="button"
                    onClick={() => onSelectWorkspace(ws)}
                    className="flex min-w-0 flex-1 flex-col text-left"
                  >
                    <span className="truncate text-xs font-medium text-gray-800">
                      {ws.split(/[\\/]/).pop() || ws}
                    </span>
                    <span className="truncate font-mono text-[10px] text-gray-400">{ws}</span>
                  </button>
                  <FloatingTooltip label={t.removeItemTip} placement="top">
                    <button
                      type="button"
                      aria-label={`${t.removeItemTip} ${ws}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveRecentWorkspace(ws);
                      }}
                      className="rounded p-1 text-gray-400 opacity-0 transition hover:bg-gray-200/70 hover:text-gray-800 group-hover:opacity-100 focus:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </FloatingTooltip>
                </div>
              ))}
              {recentWorkspaces.length === 0 && (
                <p className="py-4 text-center text-[11px] text-gray-400">{t.emptyFolders}</p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white/90 p-4 backdrop-blur-xs">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-800">
                <Clock className="h-3.5 w-3.5 text-gray-500" /> {t.recentFiles}
              </div>
              {recentFiles.length > 0 && (
                <FloatingTooltip label={t.clearAllFilesTip} placement="top">
                  <button
                    type="button"
                    onClick={onClearRecentFiles}
                    aria-label={t.clearAllFilesTip}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  >
                    <Trash2 className="h-3 w-3" /> {tc.clear}
                  </button>
                </FloatingTooltip>
              )}
            </div>
            <div className="space-y-1">
              {recentFiles.slice(0, 6).map((fp) => (
                <div
                  key={fp}
                  className="group flex items-center gap-1 rounded-lg px-2 py-1.5 transition hover:bg-gray-50"
                >
                  <button
                    type="button"
                    onClick={() => onSelectFile(fp)}
                    className="flex min-w-0 flex-1 flex-col text-left"
                  >
                    <span className="truncate text-xs font-medium text-gray-800">
                      {fp.split(/[\\/]/).pop() || fp}
                    </span>
                    <span className="truncate font-mono text-[10px] text-gray-400">{fp}</span>
                  </button>
                  <FloatingTooltip label={t.removeItemTip} placement="top">
                    <button
                      type="button"
                      aria-label={`${t.removeItemTip} ${fp}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveRecentFile(fp);
                      }}
                      className="rounded p-1 text-gray-400 opacity-0 transition hover:bg-gray-200/70 hover:text-gray-800 group-hover:opacity-100 focus:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </FloatingTooltip>
                </div>
              ))}
              {recentFiles.length === 0 && (
                <p className="py-4 text-center text-[11px] text-gray-400">{t.emptyFiles}</p>
              )}
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};
