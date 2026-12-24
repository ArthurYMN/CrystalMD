import React from 'react';
import {
  ArrowDownToLine,
  BookOpen,
  FileText,
  Info,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { UI_COPY, type AppLocale } from '../../../shared/i18n.js';
import type { ThemePreference, UpdateStatusState } from '../../../shared/types.js';
import { formatShortcut } from '../utils/shortcuts.js';
import { BrandMark } from './BrandLogo.js';
import { FloatingTooltip } from './FloatingTooltip.js';

export interface TitleBarTab {
  tabId: string;
  filePath: string | null;
  title: string;
  isDirty: boolean;
}

interface TitleBarProps {
  isMac: boolean;
  locale: AppLocale;
  tabs: TitleBarTab[];
  activeTabId: string | null;
  themePref: ThemePreference;
  inspectorOpen: boolean;
  updateState: UpdateStatusState | null;
  mcpRunning: boolean;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewNote: () => void;
  onOpenQuickOpen: () => void;
  onOpenQuickSearch: () => void;
  onOpenUpdates: () => void;
  onOpenHelp: () => void;
  onOpenSettings: () => void;
  onCycleTheme: () => void;
  onToggleInspector: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  isMac,
  locale,
  tabs,
  activeTabId,
  themePref,
  inspectorOpen,
  updateState,
  mcpRunning,
  onSelectTab,
  onCloseTab,
  onNewNote,
  onOpenQuickOpen,
  onOpenQuickSearch,
  onOpenUpdates,
  onOpenHelp,
  onOpenSettings,
  onCycleTheme,
  onToggleInspector,
}) => {
  const t = UI_COPY[locale].titleBar;
  const activeTab = tabs.find((tab) => tab.tabId === activeTabId) ?? null;

  const ThemeIcon = themePref === 'dark' ? Moon : themePref === 'light' ? Sun : Monitor;
  const themeLabel =
    themePref === 'dark'
      ? t.themeDark
      : themePref === 'light'
        ? t.themeLight
        : t.themeSystem;

  return (
    <div className="shrink-0">
      {/* Row 1: Pure Draggable Window Title Bar */}
      <header
        className={`crystal-drag-region relative flex h-10 shrink-0 select-none items-center justify-between gap-3 border-b border-gray-200 bg-white pr-3 ${
          isMac ? 'pl-[76px]' : 'pl-3'
        }`}
      >
        {/* Left: Non-interactive Brand Lockup (draggable) */}
        <div className="pointer-events-none flex shrink-0 items-center gap-2 select-none">
          <BrandMark size={18} />
          <span className="text-[12px] font-semibold tracking-tight text-gray-800">CrystalMD</span>
        </div>

        {/* Center: Pure Drag & Double-Click Zoom Area with Subtle Document Title */}
        <div className="pointer-events-none flex min-w-0 flex-1 select-none items-center justify-center px-4">
          {activeTab && (
            <div className="flex min-w-0 max-w-md items-center gap-1.5 text-xs font-medium text-gray-500">
              {activeTab.isDirty && (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-500" aria-hidden="true" />
              )}
              <span className="truncate">{activeTab.title}</span>
            </div>
          )}
        </div>

        {/* Right: Minimal Monochrome Controls */}
        <div className="crystal-no-drag relative z-10 flex shrink-0 items-center gap-1">
          <FloatingTooltip label={t.quickOpenTip} shortcut={formatShortcut(isMac, 'Mod+P')} placement="bottom">
            <button
              type="button"
              onClick={onOpenQuickOpen}
              aria-label={t.quickOpen}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] text-gray-600 hover:bg-gray-100 hover:text-gray-900"
            >
              <FileText className="h-3 w-3 text-gray-500" />
              <span className="hidden sm:inline">{t.quickOpen}</span>
              <kbd className="rounded border border-gray-200 bg-white px-1 text-[10px] text-gray-400">
                {formatShortcut(isMac, 'Mod+P')}
              </kbd>
            </button>
          </FloatingTooltip>

          <FloatingTooltip label={t.searchTip} shortcut={formatShortcut(isMac, 'Mod+K')} placement="bottom">
            <button
              type="button"
              onClick={onOpenQuickSearch}
              aria-label={t.searchTip}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] text-gray-600 hover:bg-gray-100 hover:text-gray-900"
            >
              <Search className="h-3 w-3 text-gray-500" />
              <span className="hidden sm:inline">{t.search}</span>
              <kbd className="rounded border border-gray-200 bg-white px-1 text-[10px] text-gray-400">
                {formatShortcut(isMac, 'Mod+K')}
              </kbd>
            </button>
          </FloatingTooltip>

          {updateState?.status === 'available' || updateState?.status === 'downloading' || updateState?.status === 'downloaded' ? (
            <FloatingTooltip
              label={
                updateState.status === 'downloaded'
                  ? `v${updateState.manifest?.version ?? ''} ${t.updateReady}`
                  : updateState.status === 'downloading'
                    ? `${updateState.downloadProgress?.percent ?? 0}%`
                    : `v${updateState.manifest?.version ?? ''}`
              }
              placement="bottom"
            >
              <button
                type="button"
                onClick={onOpenUpdates}
                aria-label={t.updateStatusAria}
                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
              >
                <ArrowDownToLine className={`h-3 w-3 ${updateState.status === 'downloading' ? 'animate-pulse' : ''}`} />
                <span>
                  {updateState.status === 'downloaded'
                    ? t.updateReady
                    : updateState.status === 'downloading'
                      ? `${updateState.downloadProgress?.percent ?? 0}%`
                      : `v${updateState.manifest?.version ?? ''}`}
                </span>
              </button>
            </FloatingTooltip>
          ) : (
            <FloatingTooltip label={t.updateCheckTip} placement="bottom">
              <button
                type="button"
                onClick={onOpenUpdates}
                aria-label={t.updateCheckTip}
                className="lj-icon-btn h-7 w-7"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${updateState?.status === 'checking' ? 'animate-spin' : ''}`} />
              </button>
            </FloatingTooltip>
          )}

          <FloatingTooltip label={themeLabel} placement="bottom">
            <button
              type="button"
              onClick={onCycleTheme}
              aria-label={themeLabel}
              className="lj-icon-btn h-7 w-7"
            >
              <ThemeIcon className="h-3.5 w-3.5" />
            </button>
          </FloatingTooltip>

          <FloatingTooltip label={t.helpTip} shortcut={isMac ? '⇧⌘/' : 'F1'} placement="bottom">
            <button
              type="button"
              onClick={onOpenHelp}
              aria-label={t.helpTip}
              className="lj-icon-btn h-7 w-7"
            >
              <BookOpen className="h-3.5 w-3.5" />
            </button>
          </FloatingTooltip>

          <FloatingTooltip
            label={mcpRunning ? t.settingsTipMcp : t.settingsTip}
            shortcut={formatShortcut(isMac, 'Mod+,')}
            placement="bottom"
          >
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label={t.settingsTip}
              className="lj-icon-btn relative h-7 w-7"
            >
              <Settings className="h-3.5 w-3.5" />
              {mcpRunning && (
                <span
                  className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-1 ring-white"
                  aria-hidden="true"
                />
              )}
            </button>
          </FloatingTooltip>

          <FloatingTooltip
            label={t.inspectorTip}
            shortcut={formatShortcut(isMac, 'Mod+Shift+I')}
            placement="bottom"
          >
            <button
              type="button"
              onClick={onToggleInspector}
              aria-label={t.inspectorTip}
              className={`lj-icon-btn h-7 w-7 ${inspectorOpen ? 'bg-gray-100 text-gray-900' : ''}`}
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          </FloatingTooltip>
        </div>
      </header>

      {/* Row 2: Dedicated Multi-File Tab Bar */}
      {tabs.length > 0 && (
        <nav
          aria-label={t.tabsAria}
          className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-gray-200 bg-gray-50 px-3"
        >
          {tabs.map((tab) => {
            const isActive = tab.tabId === activeTabId;
            return (
              <div
                key={tab.tabId}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    onCloseTab(tab.tabId);
                  }
                }}
                className={`group flex max-w-52 shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] transition ${
                  isActive
                    ? 'border-gray-200 bg-white font-semibold text-gray-900 shadow-2xs'
                    : 'border-transparent text-gray-600 hover:bg-gray-100/80 hover:text-gray-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.tabId)}
                  title={tab.filePath || tab.title}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                >
                  {tab.isDirty && (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-500" title={t.dirtyTitle} />
                  )}
                  <span className="truncate">{tab.title}</span>
                </button>
                <button
                  type="button"
                  aria-label={`${t.closeTabPrefix}${tab.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.tabId);
                  }}
                  className={`rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-900 ${
                    isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          <FloatingTooltip label={t.newNote} shortcut={formatShortcut(isMac, 'Mod+N')} placement="bottom">
            <button
              type="button"
              onClick={onNewNote}
              aria-label={t.newNote}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-200/70 hover:text-gray-900"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </FloatingTooltip>
        </nav>
      )}
    </div>
  );
};
