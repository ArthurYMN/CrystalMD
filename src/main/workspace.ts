import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type {
  BacklinkItem,
  ExternalFileChangeEvent,
  LocalDoc,
  LocalFolder,
  PathStatResult,
  ReadDocResult,
  SaveImageResult,
  SearchResultItem,
  WorkspaceTree,
  WriteDocResult,
} from '../shared/types.js';

export const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown', '.mdown', '.mkd', '.mkdn']);
export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico']);

const IGNORED_DIRS = new Set(['node_modules', '.git', '.obsidian', '.trash']);
const ILLEGAL_FILENAME_RE = /[<>:"/\\|?*\x00-\x1f]/;

// Tracks self-initiated writes so chokidar ignores immediate echoes (ms)
const recentSelfWrites = new Map<string, number>();

export function markSelfWrite(filePath: string): void {
  const resolved = path.resolve(filePath);
  recentSelfWrites.set(resolved, Date.now());
  // Periodic pruning
  if (recentSelfWrites.size > 200) {
    const cutoff = Date.now() - 5000;
    for (const [k, ts] of recentSelfWrites) {
      if (ts < cutoff) recentSelfWrites.delete(k);
    }
  }
}

export function isRecentSelfWrite(filePath: string, windowMs = 1500): boolean {
  const ts = recentSelfWrites.get(path.resolve(filePath));
  if (!ts) return false;
  return Date.now() - ts < windowMs;
}

export function isMarkdownFilePath(filePath: string): boolean {
  return MARKDOWN_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function isImageFilePath(filePath: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function toPosixRelative(rootPath: string, targetPath: string): string {
  return path.relative(rootPath, targetPath).split(path.sep).join('/');
}

export function stripMarkdownExtension(fileName: string): string {
  const ext = path.extname(fileName);
  if (MARKDOWN_EXTENSIONS.has(ext.toLowerCase())) {
    return fileName.slice(0, -ext.length);
  }
  return fileName;
}

function validateBaseName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') {
    throw new Error('名称不能为空或为保留目录名');
  }
  if (ILLEGAL_FILENAME_RE.test(trimmed)) {
    throw new Error('名称不能包含 / \\ : * ? " < > | 等非法字符');
  }
  return trimmed;
}

export async function statLocalPath(targetPath: string): Promise<PathStatResult> {
  try {
    const resolved = path.resolve(targetPath);
    const st = await fs.stat(resolved);
    return {
      exists: true,
      isDirectory: st.isDirectory(),
      isFile: st.isFile(),
      isMarkdown: st.isFile() && isMarkdownFilePath(resolved),
    };
  } catch {
    return { exists: false, isDirectory: false, isFile: false, isMarkdown: false };
  }
}

async function dirHasMarkdownOrSubdirs(dirPath: string): Promise<boolean> {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      if (entry.name.toLowerCase() === 'assets') {
        const hasNested = await dirHasMarkdownOrSubdirs(path.join(dirPath, entry.name));
        if (hasNested) return true;
        continue;
      }
      return true;
    }
    if (entry.isFile() && isMarkdownFilePath(entry.name)) {
      return true;
    }
  }
  return false;
}

export async function scanWorkspaceTree(rootPath: string): Promise<WorkspaceTree> {
  const resolvedRoot = path.resolve(rootPath);
  const st = await fs.stat(resolvedRoot);
  if (!st.isDirectory()) {
    throw new Error('目标路径不是文件夹');
  }

  const folders: LocalFolder[] = [];
  const docs: LocalDoc[] = [];

  async function walk(currentDir: string, parentFolderPath: string | null) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        // Hide auto-generated ./assets/ folders when they only contain images/attachments
        if (entry.name.toLowerCase() === 'assets') {
          const hasMd = await dirHasMarkdownOrSubdirs(fullPath);
          if (!hasMd) continue;
        }
        folders.push({
          id: fullPath,
          path: fullPath,
          relativePath: toPosixRelative(resolvedRoot, fullPath),
          name: entry.name,
          parentPath: parentFolderPath,
        });
        await walk(fullPath, fullPath);
      } else if (entry.isFile() && isMarkdownFilePath(entry.name)) {
        try {
          const fileStat = await fs.stat(fullPath);
          docs.push({
            id: fullPath,
            path: fullPath,
            relativePath: toPosixRelative(resolvedRoot, fullPath),
            title: stripMarkdownExtension(entry.name),
            fileName: entry.name,
            folderPath: parentFolderPath,
            mtimeMs: fileStat.mtimeMs,
            size: fileStat.size,
          });
        } catch {
          // Ignore transient files deleted mid-scan
        }
      }
    }
  }

  await walk(resolvedRoot, null);

  folders.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  docs.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN', { numeric: true }));

  return {
    rootPath: resolvedRoot,
    rootName: path.basename(resolvedRoot) || resolvedRoot,
    folders,
    docs,
  };
}

export async function readDocument(filePath: string): Promise<ReadDocResult> {
  const resolved = path.resolve(filePath);
  const [content, st] = await Promise.all([fs.readFile(resolved, 'utf-8'), fs.stat(resolved)]);
  const fileName = path.basename(resolved);
  return {
    path: resolved,
    title: stripMarkdownExtension(fileName),
    fileName,
    content,
    mtimeMs: st.mtimeMs,
    size: st.size,
  };
}

export async function writeDocument(filePath: string, content: string): Promise<WriteDocResult> {
  const resolved = path.resolve(filePath);
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  markSelfWrite(resolved);
  await fs.writeFile(resolved, content, 'utf-8');
  const st = await fs.stat(resolved);
  return {
    path: resolved,
    mtimeMs: st.mtimeMs,
    size: st.size,
  };
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function createNote(parentDir: string, baseTitle = '新建笔记'): Promise<LocalDoc> {
  const resolvedParent = path.resolve(parentDir);
  await fs.mkdir(resolvedParent, { recursive: true });
  const cleanTitle = validateBaseName(stripMarkdownExtension(baseTitle));

  let candidateTitle = cleanTitle;
  let candidatePath = path.join(resolvedParent, `${candidateTitle}.md`);
  let counter = 2;
  while (await exists(candidatePath)) {
    candidateTitle = `${cleanTitle} ${counter}`;
    candidatePath = path.join(resolvedParent, `${candidateTitle}.md`);
    counter += 1;
  }

  const initialContent = `# ${candidateTitle}\n\n`;
  markSelfWrite(candidatePath);
  await fs.writeFile(candidatePath, initialContent, 'utf-8');
  const st = await fs.stat(candidatePath);

  return {
    id: candidatePath,
    path: candidatePath,
    relativePath: path.basename(candidatePath),
    title: candidateTitle,
    fileName: path.basename(candidatePath),
    folderPath: resolvedParent,
    mtimeMs: st.mtimeMs,
    size: st.size,
  };
}

export async function createFolder(parentDir: string, baseName = '新建文件夹'): Promise<LocalFolder> {
  const resolvedParent = path.resolve(parentDir);
  await fs.mkdir(resolvedParent, { recursive: true });
  const cleanName = validateBaseName(baseName);

  let candidateName = cleanName;
  let candidatePath = path.join(resolvedParent, candidateName);
  let counter = 2;
  while (await exists(candidatePath)) {
    candidateName = `${cleanName} ${counter}`;
    candidatePath = path.join(resolvedParent, candidateName);
    counter += 1;
  }

  await fs.mkdir(candidatePath, { recursive: false });
  return {
    id: candidatePath,
    path: candidatePath,
    relativePath: candidateName,
    name: candidateName,
    parentPath: resolvedParent,
  };
}

export async function renamePath(oldPath: string, newName: string): Promise<{ oldPath: string; newPath: string }> {
  const resolvedOld = path.resolve(oldPath);
  const st = await fs.stat(resolvedOld);
  const clean = validateBaseName(newName);

  let finalName = clean;
  if (st.isFile()) {
    const oldExt = path.extname(resolvedOld);
    const hasMdExt = MARKDOWN_EXTENSIONS.has(path.extname(clean).toLowerCase());
    if (!hasMdExt && oldExt) {
      finalName = `${clean}${oldExt}`;
    }
  }

  const nextPath = path.join(path.dirname(resolvedOld), finalName);
  if (nextPath === resolvedOld) {
    return { oldPath: resolvedOld, newPath: resolvedOld };
  }
  // Allow case-only renames on case-insensitive filesystems (macOS/Windows)
  const sameInsensitive = resolvedOld.toLowerCase() === nextPath.toLowerCase();
  if (!sameInsensitive && (await exists(nextPath))) {
    throw new Error(`目标位置已存在同名项目「${finalName}」`);
  }

  markSelfWrite(resolvedOld);
  markSelfWrite(nextPath);
  await fs.rename(resolvedOld, nextPath);
  return { oldPath: resolvedOld, newPath: nextPath };
}

export async function movePath(srcPath: string, destDir: string): Promise<{ oldPath: string; newPath: string }> {
  const resolvedSrc = path.resolve(srcPath);
  const resolvedDestDir = path.resolve(destDir);
  const st = await fs.stat(resolvedSrc);

  if (st.isDirectory()) {
    const rel = path.relative(resolvedSrc, resolvedDestDir);
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
      throw new Error('不能将文件夹移动到自身或其子文件夹中');
    }
  }

  const destStat = await fs.stat(resolvedDestDir);
  if (!destStat.isDirectory()) {
    throw new Error('目标位置不是有效的文件夹');
  }

  const nextPath = path.join(resolvedDestDir, path.basename(resolvedSrc));
  if (nextPath === resolvedSrc) {
    return { oldPath: resolvedSrc, newPath: resolvedSrc };
  }
  if (await exists(nextPath)) {
    throw new Error(`目标文件夹中已存在「${path.basename(resolvedSrc)}」`);
  }

  markSelfWrite(resolvedSrc);
  markSelfWrite(nextPath);
  await fs.rename(resolvedSrc, nextPath);
  return { oldPath: resolvedSrc, newPath: nextPath };
}

function extensionFromMime(mimeType: string, fallbackName: string): string {
  const map: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/svg+xml': '.svg',
    'image/bmp': '.bmp',
  };
  const fromMime = map[mimeType.toLowerCase()];
  if (fromMime) return fromMime;
  const fromName = path.extname(fallbackName).toLowerCase();
  return IMAGE_EXTENSIONS.has(fromName) ? fromName : '.png';
}

function sanitizeImageBaseName(fileName: string): string {
  const base = path.basename(fileName, path.extname(fileName));
  const cleaned = base
    .replace(/[<>:"/\\|?*\x00-\x1f\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return cleaned;
}

function formatStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

export async function saveImageAsset(
  docPath: string,
  fileName: string,
  mimeType: string,
  bytes: Uint8Array
): Promise<SaveImageResult> {
  const resolvedDoc = path.resolve(docPath);
  const assetsDir = path.join(path.dirname(resolvedDoc), 'assets');
  await fs.mkdir(assetsDir, { recursive: true });

  const buffer = Buffer.from(bytes);
  const digest = crypto.createHash('sha256').update(buffer).digest('hex');

  // Content-based SHA-256 deduplication inside this ./assets/ directory
  try {
    const existing = await fs.readdir(assetsDir, { withFileTypes: true });
    for (const entry of existing) {
      if (!entry.isFile() || !isImageFilePath(entry.name)) continue;
      const existingPath = path.join(assetsDir, entry.name);
      try {
        const st = await fs.stat(existingPath);
        if (st.size !== buffer.length) continue;
        const existingBytes = await fs.readFile(existingPath);
        const existingHash = crypto.createHash('sha256').update(existingBytes).digest('hex');
        if (existingHash === digest) {
          return {
            relativePath: `./assets/${entry.name}`,
            absolutePath: existingPath,
            fileName: entry.name,
            deduplicated: true,
          };
        }
      } catch {
        // Skip unreadable entry
      }
    }
  } catch {
    // Ignore readdir errors
  }

  const ext = extensionFromMime(mimeType, fileName);
  const sanitizedBase = sanitizeImageBaseName(fileName);
  const baseLabel =
    sanitizedBase && sanitizedBase.toLowerCase() !== 'image' ? sanitizedBase : `img-${formatStamp()}`;

  let finalName = `${baseLabel}${ext}`;
  let targetPath = path.join(assetsDir, finalName);
  let counter = 2;
  while (await exists(targetPath)) {
    finalName = `${baseLabel}-${counter}${ext}`;
    targetPath = path.join(assetsDir, finalName);
    counter += 1;
  }

  await fs.writeFile(targetPath, buffer);
  return {
    relativePath: `./assets/${finalName}`,
    absolutePath: targetPath,
    fileName: finalName,
    deduplicated: false,
  };
}

export async function searchWorkspace(rootPath: string, query: string): Promise<SearchResultItem[]> {
  const q = query.trim().toLowerCase();
  const tree = await scanWorkspaceTree(rootPath);
  if (!q) {
    return tree.docs.slice(0, 40).map((doc) => ({
      path: doc.path,
      title: doc.title,
      relativePath: doc.relativePath,
    }));
  }

  const results: SearchResultItem[] = [];
  for (const doc of tree.docs) {
    if (results.length >= 50) break;
    const titleHit = doc.title.toLowerCase().includes(q) || doc.relativePath.toLowerCase().includes(q);
    let matchLine: string | undefined;
    let lineNumber: number | undefined;

    if (doc.size <= 2 * 1024 * 1024) {
      try {
        const text = await fs.readFile(doc.path, 'utf-8');
        const lines = text.split('\n');
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(q)) {
            matchLine = lines[i].trim().slice(0, 140);
            lineNumber = i + 1;
            break;
          }
        }
      } catch {
        // Ignore unreadable file
      }
    }

    if (titleHit || matchLine) {
      results.push({
        path: doc.path,
        title: doc.title,
        relativePath: doc.relativePath,
        matchLine,
        lineNumber,
      });
    }
  }
  return results;
}

export async function findBacklinks(rootPath: string, targetPath: string): Promise<BacklinkItem[]> {
  const resolvedRoot = path.resolve(rootPath);
  const resolvedTarget = path.resolve(targetPath);
  const targetRel = toPosixRelative(resolvedRoot, resolvedTarget);
  const targetRelNoExt = stripMarkdownExtension(targetRel);
  const targetFileName = path.basename(resolvedTarget);
  const targetTitle = stripMarkdownExtension(targetFileName);

  const tree = await scanWorkspaceTree(resolvedRoot);
  const backlinks: BacklinkItem[] = [];

  const wikiLinkRe = /\[\[([^|\]]+)(?:\|[^\]]+)?\]\]/g;
  const mdLinkRe = /\[[^\]]+\]\(([^)]+)\)/g;

  for (const doc of tree.docs) {
    if (doc.path === resolvedTarget || doc.size > 2 * 1024 * 1024) continue;
    let content = '';
    try {
      content = await fs.readFile(doc.path, 'utf-8');
    } catch {
      continue;
    }

    let matchedExcerpt: string | null = null;
    let m: RegExpExecArray | null;

    wikiLinkRe.lastIndex = 0;
    while ((m = wikiLinkRe.exec(content)) !== null) {
      const ref = m[1].trim().replace(/\\/g, '/');
      if (
        ref === targetTitle ||
        ref === targetFileName ||
        ref === targetRel ||
        ref === targetRelNoExt ||
        ref.endsWith(`/${targetTitle}`) ||
        ref.endsWith(`/${targetFileName}`)
      ) {
        const lineStart = content.lastIndexOf('\n', m.index) + 1;
        const lineEnd = content.indexOf('\n', m.index);
        matchedExcerpt = content.slice(lineStart, lineEnd === -1 ? undefined : lineEnd).trim().slice(0, 140);
        break;
      }
    }

    if (!matchedExcerpt) {
      mdLinkRe.lastIndex = 0;
      while ((m = mdLinkRe.exec(content)) !== null) {
        const rawHref = m[1].trim().split('#')[0].split('?')[0];
        if (!rawHref || /^[a-z]+:/i.test(rawHref)) continue;
        try {
          const decoded = decodeURIComponent(rawHref);
          const resolvedHref = path.resolve(path.dirname(doc.path), decoded);
          if (resolvedHref === resolvedTarget) {
            const lineStart = content.lastIndexOf('\n', m.index) + 1;
            const lineEnd = content.indexOf('\n', m.index);
            matchedExcerpt = content.slice(lineStart, lineEnd === -1 ? undefined : lineEnd).trim().slice(0, 140);
            break;
          }
        } catch {
          // Ignore malformed URI
        }
      }
    }

    if (matchedExcerpt !== null) {
      backlinks.push({
        sourcePath: doc.path,
        sourceTitle: doc.title,
        sourceRelativePath: doc.relativePath,
        excerpt: matchedExcerpt,
      });
    }
  }

  return backlinks;
}

export class WorkspaceWatcher {
  private workspaceWatcher: FSWatcher | null = null;
  private standaloneWatchers = new Map<string, FSWatcher>();
  private treeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private emit: (event: ExternalFileChangeEvent) => void;

  constructor(emit: (event: ExternalFileChangeEvent) => void) {
    this.emit = emit;
  }

  watchWorkspace(rootPath: string): void {
    this.closeWorkspace();
    const resolved = path.resolve(rootPath);
    this.workspaceWatcher = chokidar.watch(resolved, {
      ignoreInitial: true,
      ignored: (p) => {
        const base = path.basename(p);
        return base.startsWith('.') || base === 'node_modules';
      },
      depth: 12,
      awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 50 },
    });

    const scheduleTreeRefresh = () => {
      if (this.treeDebounceTimer) clearTimeout(this.treeDebounceTimer);
      this.treeDebounceTimer = setTimeout(() => {
        this.treeDebounceTimer = null;
        this.emit({ type: 'tree-changed' });
      }, 260);
    };

    this.workspaceWatcher.on('add', (p) => {
      if (isMarkdownFilePath(p) && !isRecentSelfWrite(p)) scheduleTreeRefresh();
    });
    this.workspaceWatcher.on('addDir', () => scheduleTreeRefresh());
    this.workspaceWatcher.on('unlinkDir', () => scheduleTreeRefresh());
    this.workspaceWatcher.on('unlink', (p) => {
      if (!isMarkdownFilePath(p)) return;
      if (!isRecentSelfWrite(p)) {
        this.emit({ type: 'file-deleted', path: path.resolve(p) });
        scheduleTreeRefresh();
      }
    });
    this.workspaceWatcher.on('change', async (p) => {
      if (!isMarkdownFilePath(p) || isRecentSelfWrite(p)) return;
      try {
        const st = await fs.stat(p);
        this.emit({ type: 'file-changed', path: path.resolve(p), mtimeMs: st.mtimeMs });
      } catch {
        // Ignore disappeared file
      }
    });
  }

  watchStandaloneFile(filePath: string): void {
    const resolved = path.resolve(filePath);
    if (this.standaloneWatchers.has(resolved)) return;
    const watcher = chokidar.watch(resolved, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 50 },
    });
    watcher.on('change', async () => {
      if (isRecentSelfWrite(resolved)) return;
      try {
        const st = await fs.stat(resolved);
        this.emit({ type: 'file-changed', path: resolved, mtimeMs: st.mtimeMs });
      } catch {
        // Ignore
      }
    });
    watcher.on('unlink', () => {
      if (!isRecentSelfWrite(resolved)) {
        this.emit({ type: 'file-deleted', path: resolved });
      }
    });
    this.standaloneWatchers.set(resolved, watcher);
  }

  closeWorkspace(): void {
    if (this.treeDebounceTimer) {
      clearTimeout(this.treeDebounceTimer);
      this.treeDebounceTimer = null;
    }
    if (this.workspaceWatcher) {
      void this.workspaceWatcher.close();
      this.workspaceWatcher = null;
    }
  }

  closeAll(): void {
    this.closeWorkspace();
    for (const w of this.standaloneWatchers.values()) {
      void w.close();
    }
    this.standaloneWatchers.clear();
  }
}
