import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { LocalDoc, LocalFolder } from '../../../shared/types.js';

interface LocalFolderTreeProps {
  rootPath: string;
  rootName: string;
  folders: LocalFolder[];
  docs: LocalDoc[];
  activeDocPath: string | null;
  onSelectDoc: (docPath: string) => void;
  onCreateDoc: (parentDir: string, baseTitle?: string) => Promise<LocalDoc | void>;
  onCreateFolder: (parentDir: string, baseName?: string) => Promise<LocalFolder | void>;
  onRenamePath: (oldPath: string, newName: string) => Promise<void>;
  onMovePath: (srcPath: string, destDir: string) => Promise<void>;
  onTrashPath: (targetPath: string, label: string, isDirectory: boolean) => void;
  onRevealInFolder: (targetPath: string) => void;
  onRefresh: () => void;
  onChangeWorkspace: () => void;
}

export const LocalFolderTree: React.FC<LocalFolderTreeProps> = ({
  rootPath,
  rootName,
  folders,
  docs,
  activeDocPath,
  onSelectDoc,
  onCreateDoc,
  onCreateFolder,
  onRenamePath,
  onMovePath,
  onTrashPath,
  onRevealInFolder,
  onRefresh,
  onChangeWorkspace,
}) => {
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set());
  const seenTopFolderPathsRef = useRef<Set<string>>(new Set());
  const [creatingPending, setCreatingPending] = useState(false);
  const [filterText, setFilterText] = useState('');

  const [editingDocPath, setEditingDocPath] = useState<string | null>(null);
  const [editingDocTitle, setEditingDocTitle] = useState('');
  const [editingFolderPath, setEditingFolderPath] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState('');
  const [dragOverFolderPath, setDragOverFolderPath] = useState<string | null | 'root'>(null);
  const [draggingItem, setDraggingItem] = useState<{
    kind: 'doc' | 'folder';
    path: string;
    parentPath: string | null;
  } | null>(null);

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.path, f])), [folders]);

  // Reset seen folder tracker when switching workspace root
  useEffect(() => {
    seenTopFolderPathsRef.current = new Set();
    setExpandedPaths(new Set());
    setFilterText('');
  }, [rootPath]);

  // Auto-expand top-level folders on initial scan + ancestor chain of active doc
  useEffect(() => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      for (const f of folders) {
        if (!f.parentPath && !seenTopFolderPathsRef.current.has(f.path)) {
          seenTopFolderPathsRef.current.add(f.path);
          next.add(f.path);
        }
      }
      const activeDoc = docs.find((d) => d.path === activeDocPath);
      let cursor = activeDoc?.folderPath || null;
      const seen = new Set<string>();
      while (cursor && !seen.has(cursor)) {
        seen.add(cursor);
        next.add(cursor);
        cursor = folderMap.get(cursor)?.parentPath || null;
      }
      return next;
    });
  }, [activeDocPath, folders, docs, folderMap]);

  const normalizedFilter = filterText.trim().toLowerCase();

  const filteredDocs = useMemo(() => {
    if (!normalizedFilter) return docs;
    return docs.filter(
      (d) =>
        d.title.toLowerCase().includes(normalizedFilter) ||
        d.relativePath.toLowerCase().includes(normalizedFilter)
    );
  }, [docs, normalizedFilter]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, LocalFolder[]>();
    for (const f of folders) {
      const key = f.parentPath && folderMap.has(f.parentPath) ? f.parentPath : null;
      const list = map.get(key) || [];
      list.push(f);
      map.set(key, list);
    }
    return map;
  }, [folders, folderMap]);

  const docsByFolder = useMemo(() => {
    const map = new Map<string | null, LocalDoc[]>();
    for (const d of filteredDocs) {
      const key = d.folderPath && folderMap.has(d.folderPath) ? d.folderPath : null;
      const list = map.get(key) || [];
      list.push(d);
      map.set(key, list);
    }
    return map;
  }, [filteredDocs, folderMap]);

  function toggleExpand(folderPath: string) {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  }

  async function startCreate(mode: 'doc' | 'folder', parentDir: string) {
    if (creatingPending) return;
    setCreatingPending(true);
    if (parentDir !== rootPath) {
      setExpandedPaths((prev) => new Set(prev).add(parentDir));
    }
    try {
      if (mode === 'folder') {
        const created = await onCreateFolder(parentDir, '新建文件夹');
        if (created && created.path) {
          setEditingDocPath(null);
          setEditingFolderPath(created.path);
          setEditingFolderName(created.name);
        }
      } else {
        const created = await onCreateDoc(parentDir, '新建笔记');
        if (created && created.path) {
          setEditingFolderPath(null);
          setEditingDocPath(created.path);
          setEditingDocTitle(created.title);
        }
      }
    } finally {
      setCreatingPending(false);
    }
  }

  async function commitDocRename(doc: LocalDoc) {
    const trimmed = editingDocTitle.trim();
    setEditingDocPath(null);
    if (trimmed && trimmed !== doc.title) {
      await onRenamePath(doc.path, trimmed);
    }
  }

  async function commitFolderRename(folder: LocalFolder) {
    const trimmed = editingFolderName.trim();
    setEditingFolderPath(null);
    if (trimmed && trimmed !== folder.name) {
      await onRenamePath(folder.path, trimmed);
    }
  }

  function clearDragState() {
    setDraggingItem(null);
    setDragOverFolderPath(null);
  }

  async function handleDropOnTarget(e: React.DragEvent, destDir: string) {
    e.preventDefault();
    e.stopPropagation();
    clearDragState();
    const raw = e.dataTransfer.getData('application/x-crystal-tree');
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as { kind: 'doc' | 'folder'; path: string };
      if (payload.path === destDir) return;
      await onMovePath(payload.path, destDir);
      if (destDir !== rootPath) {
        setExpandedPaths((prev) => new Set(prev).add(destDir));
      }
    } catch {
      // Ignore invalid drop
    }
  }

  function renderDocNode(doc: LocalDoc, depth: number) {
    const isActive = doc.path === activeDocPath;
    const isEditing = editingDocPath === doc.path;
    const parentPath = doc.folderPath ?? null;

    return (
      <div key={doc.path} className="relative">
        {depth > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -left-2.5 top-1/2 w-2.5 border-t border-dashed border-gray-300"
          />
        )}
        <div
          draggable={!isEditing}
          onDragStart={(e) => {
            e.stopPropagation();
            setDraggingItem({ kind: 'doc', path: doc.path, parentPath });
            e.dataTransfer.setData('application/x-crystal-tree', JSON.stringify({ kind: 'doc', path: doc.path }));
          }}
          onDragEnd={clearDragState}
          className={`group flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-xs transition ${
            isActive
              ? 'bg-gray-100 font-semibold text-gray-900 ring-1 ring-inset ring-gray-200'
              : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
          }`}
        >
            {isEditing ? (
            <div className="flex flex-1 items-center gap-1">
              <FileText className="h-3.5 w-3.5 shrink-0 text-gray-600" />
              <input
                autoFocus
                value={editingDocTitle}
                placeholder="输入笔记名称"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setEditingDocTitle(e.target.value)}
                onBlur={() => commitDocRename(doc)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    await commitDocRename(doc);
                  } else if (e.key === 'Escape') {
                    setEditingDocPath(null);
                  }
                }}
                className="min-w-0 flex-1 rounded border border-gray-300 bg-white px-1.5 py-0.5 text-xs font-normal"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => commitDocRename(doc)}
                className="rounded p-0.5 text-gray-600 hover:bg-gray-100"
              >
                <Check className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onSelectDoc(doc.path)}
                title={doc.relativePath}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                <FileText className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-gray-900' : 'text-gray-400'}`} />
                <span className="min-w-0 flex-1 truncate">{doc.title}</span>
              </button>
              <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex">
                <button
                  type="button"
                  title="重命名文件"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingFolderPath(null);
                    setEditingDocPath(doc.path);
                    setEditingDocTitle(doc.title);
                  }}
                  className="rounded p-0.5 text-gray-400 hover:bg-white hover:text-gray-900"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="在文件管理器中显示"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRevealInFolder(doc.path);
                  }}
                  className="rounded p-0.5 text-gray-400 hover:bg-white hover:text-gray-900"
                >
                  <FolderOutput className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="移入废纸篓"
                  onClick={(e) => {
                    e.stopPropagation();
                    onTrashPath(doc.path, doc.fileName, false);
                  }}
                  className="rounded p-0.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  function renderFolderNode(folder: LocalFolder, depth: number): React.ReactNode {
    const isExpanded = normalizedFilter ? true : expandedPaths.has(folder.path);
    const childFolders = childrenByParent.get(folder.path) || [];
    const childDocs = docsByFolder.get(folder.path) || [];
    const totalChildren = childFolders.length + childDocs.length;
    const isEditing = editingFolderPath === folder.path;
    const isDragTarget = dragOverFolderPath === folder.path;

    return (
      <div key={folder.path} className="relative select-none">
        {depth > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -left-2.5 top-[13px] w-2.5 border-t border-dashed border-gray-300"
          />
        )}
        <div
          draggable={!isEditing}
          onDragStart={(e) => {
            e.stopPropagation();
            setDraggingItem({ kind: 'folder', path: folder.path, parentPath: folder.parentPath });
            e.dataTransfer.setData('application/x-crystal-tree', JSON.stringify({ kind: 'folder', path: folder.path }));
          }}
          onDragEnd={clearDragState}
          onDragOver={(e) => {
            if (!draggingItem || draggingItem.path === folder.path || draggingItem.parentPath === folder.path) return;
            e.preventDefault();
            e.stopPropagation();
            setDragOverFolderPath(folder.path);
          }}
          onDragLeave={() => setDragOverFolderPath((curr) => (curr === folder.path ? null : curr))}
          onDrop={(e) => handleDropOnTarget(e, folder.path)}
          className={`group flex items-center gap-1 rounded-md px-1.5 py-1 text-xs transition ${
            isDragTarget ? 'bg-blue-50 ring-1 ring-blue-400' : 'hover:bg-gray-50'
          }`}
        >
          <button
            type="button"
            onClick={() => toggleExpand(folder.path)}
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-gray-400 hover:text-gray-700"
            aria-label={isExpanded ? `折叠 ${folder.name}` : `展开 ${folder.name}`}
          >
            {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>

          {isExpanded ? (
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-gray-500" />
          ) : (
            <Folder className="h-3.5 w-3.5 shrink-0 text-gray-500" />
          )}

          {isEditing ? (
            <div className="flex flex-1 items-center gap-1">
              <input
                autoFocus
                value={editingFolderName}
                placeholder="输入文件夹名"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setEditingFolderName(e.target.value)}
                onBlur={() => commitFolderRename(folder)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    await commitFolderRename(folder);
                  } else if (e.key === 'Escape') {
                    setEditingFolderPath(null);
                  }
                }}
                className="min-w-0 flex-1 rounded border border-gray-300 bg-white px-1.5 py-0.5 text-xs"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => commitFolderRename(folder)}
                className="rounded p-0.5 text-gray-600 hover:bg-gray-100"
              >
                <Check className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => toggleExpand(folder.path)}
                className="min-w-0 flex-1 truncate text-left font-medium text-gray-800"
              >
                {folder.name}
              </button>
              <span
                className="shrink-0 rounded bg-gray-100 px-1.5 py-0.2 text-[10px] tabular-nums text-gray-500 group-hover:hidden"
                title={`${childFolders.length} 个子目录 · ${childDocs.length} 篇笔记`}
              >
                {totalChildren}
              </span>
              <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex">
                <button
                  type="button"
                  title="在此文件夹新建笔记"
                  onClick={() => startCreate('doc', folder.path)}
                  className="rounded p-0.5 text-gray-500 hover:bg-white hover:text-gray-900"
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="新建子文件夹"
                  onClick={() => startCreate('folder', folder.path)}
                  className="rounded p-0.5 text-gray-500 hover:bg-white hover:text-gray-900"
                >
                  <FolderPlus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="重命名文件夹"
                  onClick={() => {
                    setEditingFolderPath(folder.path);
                    setEditingFolderName(folder.name);
                  }}
                  className="rounded p-0.5 text-gray-500 hover:bg-white hover:text-gray-900"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="在文件管理器中显示"
                  onClick={() => onRevealInFolder(folder.path)}
                  className="rounded p-0.5 text-gray-500 hover:bg-white hover:text-gray-900"
                >
                  <FolderOutput className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="删除文件夹（移入废纸篓）"
                  onClick={() => onTrashPath(folder.path, folder.name, true)}
                  className="rounded p-0.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </>
          )}
        </div>

        {isExpanded && (
          <div className="relative ml-[13px] mt-0.5 space-y-0.5 border-l border-dashed border-gray-300 pl-2.5">
            {childFolders.map((cf) => renderFolderNode(cf, depth + 1))}
            {childDocs.map((cd) => renderDocNode(cd, depth + 1))}
          </div>
        )}
      </div>
    );
  }

  const rootFolders = childrenByParent.get(null) || [];
  const rootDocs = docsByFolder.get(null) || [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Workspace Folder Banner & Quick Actions */}
      <div className="mb-2 shrink-0 space-y-1.5">
        <div className="flex items-center justify-between gap-1 rounded-lg bg-gray-50 px-2 py-1.5">
          <button
            type="button"
            onClick={onChangeWorkspace}
            title={`当前工作区：${rootPath}（点击切换文件夹）`}
            className="min-w-0 flex-1 truncate text-left text-[11px] font-semibold text-gray-800 hover:text-blue-600"
          >
            {rootName}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            title="重新扫描文件夹"
            className="rounded p-1 text-gray-400 hover:bg-white hover:text-gray-800"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={creatingPending}
            onClick={() => startCreate('doc', rootPath)}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-[11px] font-medium text-gray-700 transition hover:bg-gray-50 hover:text-gray-900 disabled:opacity-50"
          >
            <Plus className="h-3 w-3" /> 新建笔记
          </button>
          <button
            type="button"
            disabled={creatingPending}
            onClick={() => startCreate('folder', rootPath)}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-[11px] font-medium text-gray-700 transition hover:bg-gray-50 hover:text-gray-900 disabled:opacity-50"
          >
            <FolderPlus className="h-3 w-3" /> 新建目录
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="过滤当前目录笔记..."
            className="w-full rounded-lg border border-gray-200 bg-gray-50 py-1 pr-6 pl-6 text-[11px] text-gray-800 placeholder:text-gray-400"
          />
          {filterText && (
            <button
              type="button"
              onClick={() => setFilterText('')}
              aria-label="清空过滤"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:text-gray-700"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {draggingItem && draggingItem.parentPath !== null && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOverFolderPath('root');
          }}
          onDragLeave={() => setDragOverFolderPath((curr) => (curr === 'root' ? null : curr))}
          onDrop={(e) => handleDropOnTarget(e, rootPath)}
          className={`mb-2 shrink-0 rounded-lg border border-dashed px-2 py-1.5 text-center text-[11px] font-medium transition ${
            dragOverFolderPath === 'root'
              ? 'border-blue-400 bg-blue-50 text-blue-700'
              : 'border-gray-300 bg-gray-50 text-gray-500'
          }`}
        >
          拖到此处移至根目录
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain rounded-lg py-0.5 pr-0.5">
        {rootFolders.map((f) => renderFolderNode(f, 0))}
        {rootDocs.map((d) => renderDocNode(d, 0))}
        {folders.length === 0 && filteredDocs.length === 0 && (
          <p className="py-6 text-center text-[11px] text-gray-400">
            {normalizedFilter ? '没有匹配的 Markdown 笔记' : '当前文件夹暂无笔记，点击上方新建'}
          </p>
        )}
      </div>
    </div>
  );
};
