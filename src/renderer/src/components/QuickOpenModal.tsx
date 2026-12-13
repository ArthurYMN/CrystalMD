import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, FolderOpen, Hash, Heading, Search } from 'lucide-react';
import type { OutlineHeadingItem } from '../utils/outlineTree.js';
import { formatShortcut } from '../utils/shortcuts.js';
import {
  fuzzyMatch,
  parseQuickOpenQuery,
  rankQuickOpenFiles,
  type QuickOpenCandidate,
  type ScoredQuickOpenItem,
} from '../utils/fuzzyMatch.js';

interface QuickOpenModalProps {
  open: boolean;
  isMac: boolean;
  candidates: QuickOpenCandidate[];
  hasActiveDoc: boolean;
  activeDocTitle: string | null;
  activeDocLineCount: number;
  activeHeadings: OutlineHeadingItem[];
  hasWorkspace: boolean;
  onClose: () => void;
  onSelectCandidate: (candidate: QuickOpenCandidate, lineNumber: number | null) => void;
  onJumpToLine: (lineNumber: number) => void;
  onJumpToHeading: (headingIndex: number) => void;
  onSwitchToFullTextSearch: (initialQuery: string) => void;
  onOpenFolder: () => void;
  onOpenFile: () => void;
}

interface HighlightedHeading {
  item: OutlineHeadingItem;
  score: number;
  indices: number[];
}

function renderHighlightedText(text: string, indices: number[]): React.ReactNode {
  if (!indices || indices.length === 0) return text;
  const hitSet = new Set(indices);
  const parts: React.ReactNode[] = [];
  let buf = '';
  let bufMatched = hitSet.has(0);

  for (let i = 0; i < text.length; i++) {
    const isHit = hitSet.has(i);
    if (i > 0 && isHit !== bufMatched) {
      parts.push(
        bufMatched ? (
          <mark key={`m-${i}`} className="lj-quick-open-mark">
            {buf}
          </mark>
        ) : (
          <React.Fragment key={`t-${i}`}>{buf}</React.Fragment>
        )
      );
      buf = '';
      bufMatched = isHit;
    }
    buf += text[i];
  }
  if (buf) {
    parts.push(
      bufMatched ? (
        <mark key="m-end" className="lj-quick-open-mark">
          {buf}
        </mark>
      ) : (
        <React.Fragment key="t-end">{buf}</React.Fragment>
      )
    );
  }
  return parts;
}

export const QuickOpenModal: React.FC<QuickOpenModalProps> = ({
  open,
  isMac,
  candidates,
  hasActiveDoc,
  activeDocTitle,
  activeDocLineCount,
  activeHeadings,
  hasWorkspace,
  onClose,
  onSelectCandidate,
  onJumpToLine,
  onJumpToHeading,
  onSwitchToFullTextSearch,
  onOpenFolder,
  onOpenFile,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [rawQuery, setRawQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setRawQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback light-dismiss for runtimes without HTMLDialogElement closedby support
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };
    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const parsed = useMemo(() => parseQuickOpenQuery(rawQuery), [rawQuery]);

  const fileResults = useMemo<ScoredQuickOpenItem[]>(() => {
    if (parsed.mode !== 'files') return [];
    return rankQuickOpenFiles(candidates, parsed.query, 60);
  }, [candidates, parsed]);

  const headingResults = useMemo<HighlightedHeading[]>(() => {
    if (parsed.mode !== 'heading') return [];
    if (!parsed.query) {
      return activeHeadings.map((item) => ({ item, score: 0, indices: [] }));
    }
    const matched: HighlightedHeading[] = [];
    for (const item of activeHeadings) {
      const res = fuzzyMatch(parsed.query, item.text);
      if (res.matched) {
        matched.push({ item, score: res.score, indices: res.indices });
      }
    }
    matched.sort((a, b) => b.score - a.score || a.item.index - b.item.index);
    return matched;
  }, [activeHeadings, parsed]);

  const activeListLength =
    parsed.mode === 'files'
      ? fileResults.length
      : parsed.mode === 'heading'
        ? headingResults.length
        : 1;

  useEffect(() => {
    setActiveIndex(0);
  }, [rawQuery]);

  useEffect(() => {
    const listEl = listRef.current;
    if (!listEl) return;
    const target = listEl.querySelector(`[data-qo-index="${activeIndex}"]`) as HTMLElement | null;
    target?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, fileResults.length, headingResults.length, parsed.mode]);

  function commitSelection(index = activeIndex) {
    if (parsed.mode === 'files') {
      const item = fileResults[index];
      if (!item) return;
      onSelectCandidate(item.candidate, parsed.lineNumber);
      onClose();
      return;
    }
    if (parsed.mode === 'line') {
      if (!hasActiveDoc || !parsed.lineNumber) return;
      const clamped = Math.min(Math.max(1, activeDocLineCount), Math.max(1, parsed.lineNumber));
      onJumpToLine(clamped);
      onClose();
      return;
    }
    if (parsed.mode === 'heading') {
      const item = headingResults[index];
      if (!item) return;
      onJumpToHeading(item.item.index);
      onClose();
      return;
    }
    if (parsed.mode === 'fulltext') {
      onClose();
      onSwitchToFullTextSearch(parsed.query);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const isNext = e.key === 'ArrowDown' || (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'n');
    const isPrev = e.key === 'ArrowUp' || (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'p');

    if (isNext) {
      e.preventDefault();
      if (activeListLength > 0) {
        setActiveIndex((i) => (i + 1) % activeListLength);
      }
      return;
    }
    if (isPrev) {
      e.preventDefault();
      if (activeListLength > 0) {
        setActiveIndex((i) => (i - 1 + activeListLength) % activeListLength);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      commitSelection();
    }
  }

  const ModeIcon =
    parsed.mode === 'line'
      ? Hash
      : parsed.mode === 'heading'
        ? Heading
        : parsed.mode === 'fulltext'
          ? Search
          : FileText;

  return (
    <dialog
      ref={dialogRef}
      aria-label="转到文件 (Quick Open)"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="mx-auto mt-[11vh] mb-auto w-[92vw] max-w-xl overflow-hidden rounded-2xl border border-gray-200 bg-white p-0 text-gray-900 shadow-2xl"
    >
      {/* Top Palette Input */}
      <div className="flex items-center gap-2.5 border-b border-gray-100 px-3.5 py-2.5">
        <ModeIcon className="h-4 w-4 shrink-0 text-blue-600" />
        <input
          ref={inputRef}
          type="text"
          autoFocus
          value={rawQuery}
          onChange={(e) => setRawQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入文件名快速跳转（前缀 : 行号 · @ 文档标题 · ? 全文搜索）..."
          className="lj-quick-open-input min-w-0 flex-1 py-1 text-xs text-gray-900 placeholder:text-gray-400"
        />
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="shrink-0 rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] text-gray-500 hover:bg-gray-100 hover:text-gray-800"
        >
          Esc
        </button>
      </div>

      {/* Results List */}
      <div ref={listRef} className="max-h-[52vh] overflow-y-auto overscroll-contain p-2">
        {parsed.mode === 'files' && (
          <>
            {fileResults.length === 0 ? (
              <div className="py-8 text-center">
                {candidates.length === 0 ? (
                  <div className="space-y-3">
                    <p className="text-xs text-gray-500">当前尚无已打开标签页、最近文件或工作区笔记</p>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenFolder();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800"
                      >
                        <FolderOpen className="h-3.5 w-3.5" /> 打开工作区文件夹
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenFile();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                      >
                        <FileText className="h-3.5 w-3.5" /> 打开单个文件
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">未找到匹配「{parsed.query}」的文件</p>
                )}
              </div>
            ) : (
              <div className="space-y-0.5">
                {fileResults.map((item, idx) => {
                  const { candidate, titleIndices, pathIndices } = item;
                  const isActive = idx === activeIndex;
                  const showPath = candidate.relativePath && candidate.relativePath !== candidate.fileName;
                  return (
                    <button
                      key={candidate.id}
                      type="button"
                      data-qo-index={idx}
                      onMouseMove={() => {
                        if (activeIndex !== idx) setActiveIndex(idx);
                      }}
                      onClick={() => commitSelection(idx)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                        isActive ? 'bg-blue-50 ring-1 ring-blue-200' : 'hover:bg-gray-50'
                      }`}
                    >
                      <FileText
                        className={`h-4 w-4 shrink-0 ${
                          candidate.isActiveTab || isActive ? 'text-blue-600' : 'text-gray-400'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {candidate.isDirty && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-500" title="未保存改动" />
                          )}
                          <span className="truncate text-xs font-semibold text-gray-900">
                            {renderHighlightedText(candidate.title, titleIndices)}
                          </span>
                          {parsed.lineNumber !== null && (
                            <span className="lj-quick-open-badge-active shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium">
                              :{parsed.lineNumber}
                            </span>
                          )}
                        </div>
                        {showPath && (
                          <div className="mt-0.5 truncate font-mono text-[10px] text-gray-400">
                            {renderHighlightedText(candidate.relativePath, pathIndices)}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {candidate.isActiveTab ? (
                          <span className="lj-quick-open-badge-active rounded px-1.5 py-0.5 text-[10px] font-medium">
                            当前
                          </span>
                        ) : candidate.isOpenTab ? (
                          <span className="lj-quick-open-badge rounded px-1.5 py-0.5 text-[10px] font-medium">
                            已打开
                          </span>
                        ) : candidate.recentIndex >= 0 ? (
                          <span className="lj-quick-open-badge rounded px-1.5 py-0.5 text-[10px]">
                            最近
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {parsed.mode === 'line' && (
          <div className="p-2">
            {!hasActiveDoc ? (
              <p className="py-6 text-center text-xs text-gray-400">当前没有打开的文档，请先选择或打开一篇笔记</p>
            ) : parsed.lineNumber === null ? (
              <div className="rounded-lg bg-gray-50 px-3 py-3 text-xs text-gray-600">
                当前文档「{activeDocTitle}」共 <span className="font-mono font-semibold">{activeDocLineCount}</span> 行。
                输入行号（例如 <code className="rounded bg-gray-200 px-1 py-0.5 font-mono text-[11px]">:12</code>）后按回车跳转。
              </div>
            ) : (
              <button
                type="button"
                data-qo-index={0}
                onClick={() => commitSelection(0)}
                className="flex w-full items-center justify-between rounded-lg bg-blue-50 px-3 py-2.5 text-left text-xs ring-1 ring-blue-200"
              >
                <span className="font-medium text-gray-900">
                  跳转到「{activeDocTitle}」第{' '}
                  <span className="font-mono font-bold text-blue-600">
                    {Math.min(Math.max(1, activeDocLineCount), parsed.lineNumber)}
                  </span>{' '}
                  行
                </span>
                <span className="font-mono text-[10px] text-gray-400">共 {activeDocLineCount} 行 · ↵</span>
              </button>
            )}
          </div>
        )}

        {parsed.mode === 'heading' && (
          <>
            {!hasActiveDoc ? (
              <p className="py-6 text-center text-xs text-gray-400">当前没有打开的文档</p>
            ) : headingResults.length === 0 ? (
              <p className="py-6 text-center text-xs text-gray-400">
                {activeHeadings.length === 0 ? '当前文档暂无标题' : `未找到匹配「${parsed.query}」的标题`}
              </p>
            ) : (
              <div className="space-y-0.5">
                {headingResults.map((entry, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={`${entry.item.index}-${entry.item.text}`}
                      type="button"
                      data-qo-index={idx}
                      onMouseMove={() => {
                        if (activeIndex !== idx) setActiveIndex(idx);
                      }}
                      onClick={() => commitSelection(idx)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                        isActive ? 'bg-blue-50 ring-1 ring-blue-200' : 'hover:bg-gray-50'
                      }`}
                    >
                      <span className="lj-quick-open-badge shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                        H{entry.item.level}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium text-gray-900">
                        {renderHighlightedText(entry.item.text, entry.indices)}
                      </span>
                      {entry.item.lineIndex !== undefined && (
                        <span className="shrink-0 font-mono text-[10px] text-gray-400">
                          L{entry.item.lineIndex + 1}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {parsed.mode === 'fulltext' && (
          <div className="p-2">
            <button
              type="button"
              data-qo-index={0}
              onClick={() => commitSelection(0)}
              className="flex w-full items-center justify-between rounded-lg bg-blue-50 px-3 py-2.5 text-left text-xs ring-1 ring-blue-200"
            >
              <span className="font-medium text-gray-900">
                {hasWorkspace
                  ? parsed.query
                    ? `在工作区全文搜索「${parsed.query}」`
                    : '切换到工作区全文搜索...'
                  : '打开工作区全文搜索窗口'}
              </span>
              <span className="font-mono text-[10px] text-gray-400">↵</span>
            </button>
          </div>
        )}
      </div>

      {/* Footer Hints */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-gray-50 px-3.5 py-2 text-[10px] text-gray-500">
        <div className="flex flex-wrap items-center gap-2.5">
          <span>↑↓ 选择</span>
          <span>↵ 打开</span>
          <span>: 行号</span>
          <span>@ 标题</span>
          <span>? 全文</span>
        </div>
        <div className="flex items-center gap-2">
          {parsed.mode === 'files' && fileResults.length > 0 && (
            <span className="font-mono tabular-nums text-gray-400">
              {fileResults.length} / {candidates.length}
            </span>
          )}
          {parsed.mode === 'heading' && headingResults.length > 0 && (
            <span className="font-mono tabular-nums text-gray-400">
              {headingResults.length} / {activeHeadings.length}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onSwitchToFullTextSearch(parsed.mode === 'files' ? parsed.query : '');
            }}
            className="rounded border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900"
          >
            全文搜索 {formatShortcut(isMac, 'Mod+K')}
          </button>
        </div>
      </div>
    </dialog>
  );
};
