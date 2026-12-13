import React, { useEffect, useRef, useState } from 'react';
import { FileText, Search } from 'lucide-react';
import type { SearchResultItem } from '../../../shared/types.js';
import { NativeModal } from './NativeModal.js';

interface QuickSearchModalProps {
  open: boolean;
  workspaceRoot: string | null;
  initialQuery?: string;
  onClose: () => void;
  onSelectFile: (filePath: string) => void;
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  open,
  workspaceRoot,
  initialQuery = '',
  onClose,
  onSelectFile,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery || '');
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 30);
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open || !workspaceRoot) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const rows = await window.crystalAPI.searchWorkspace(workspaceRoot, query);
        if (!cancelled) {
          setResults(rows);
          setActiveIndex(0);
        }
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, workspaceRoot, query]);

  function handleSelect(item: SearchResultItem) {
    onSelectFile(item.path);
    onClose();
  }

  return (
    <NativeModal open={open} onClose={onClose} title="快速查找笔记" maxWidthClass="max-w-xl">
      <div className="space-y-3">
        {!workspaceRoot ? (
          <p className="py-6 text-center text-xs text-gray-500">请先打开一个本地文件夹工作区，再搜索其中的 Markdown 笔记。</p>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveIndex((i) => Math.min(results.length - 1, i + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveIndex((i) => Math.max(0, i - 1));
                  } else if (e.key === 'Enter' && results[activeIndex]) {
                    e.preventDefault();
                    handleSelect(results[activeIndex]);
                  }
                }}
                placeholder="输入文件名或正文关键词（支持方向键选择，回车打开）..."
                className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2.5 pr-3 pl-9 text-xs text-gray-900"
              />
            </div>

            <div className="max-h-80 space-y-1 overflow-y-auto">
              {loading && results.length === 0 && (
                <div className="py-6 text-center text-xs text-gray-400">正在检索本地文件...</div>
              )}
              {!loading && results.length === 0 && (
                <div className="py-6 text-center text-xs text-gray-400">未找到匹配的 Markdown 笔记</div>
              )}
              {results.map((item, idx) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => handleSelect(item)}
                  className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left transition ${
                    idx === activeIndex ? 'bg-blue-50 ring-1 ring-blue-200' : 'hover:bg-gray-50'
                  }`}
                >
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-gray-900">{item.title}</span>
                      <span className="truncate font-mono text-[10px] text-gray-400">{item.relativePath}</span>
                    </div>
                    {item.matchLine && (
                      <div className="mt-0.5 truncate text-[11px] text-gray-500">
                        {item.lineNumber ? `L${item.lineNumber}: ` : ''}
                        {item.matchLine}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </NativeModal>
  );
};
