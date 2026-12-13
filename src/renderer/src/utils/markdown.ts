import createDOMPurify from 'dompurify';
import { marked } from 'marked';
import TurndownService from 'turndown';
import type { OutlineHeadingItem } from './outlineTree.js';

export interface ForwardLinkItem {
  kind: 'wiki' | 'file';
  target: string;
  label: string;
}

function getDOMPurify() {
  if (typeof window !== 'undefined') {
    return createDOMPurify(window);
  }
  return null;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Pure POSIX-friendly path helpers safe for both browser/renderer and Node test environments.
 */
function dirNameAny(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx <= 0 ? '' : normalized.slice(0, idx);
}

function resolveRelativePath(baseDir: string, relPath: string): string {
  const cleanRel = relPath.replace(/\\/g, '/');
  if (/^[a-zA-Z]:\//.test(cleanRel) || cleanRel.startsWith('/')) {
    return cleanRel;
  }
  const baseParts = baseDir.replace(/\\/g, '/').split('/').filter((p, i) => i === 0 ? true : p.length > 0);
  // Preserve Windows drive root or leading '/'
  const hasLeadingSlash = baseDir.replace(/\\/g, '/').startsWith('/');
  const stack = hasLeadingSlash ? baseDir.replace(/\\/g, '/').split('/').filter(Boolean) : baseParts;

  for (const seg of cleanRel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (stack.length > 0 && !/^[a-zA-Z]:$/.test(stack[stack.length - 1])) {
        stack.pop();
      }
    } else {
      stack.push(seg);
    }
  }
  return (hasLeadingSlash ? '/' : '') + stack.join('/');
}

export function toLocalAssetUrl(src: string, docPath: string | null): string {
  const trimmed = src.trim();
  if (!trimmed) return trimmed;
  if (/^(https?:|data:|blob:|crystal-asset:)/i.test(trimmed)) {
    return trimmed;
  }
  if (!docPath) return trimmed;
  const docDir = dirNameAny(docPath);
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    // keep raw
  }
  const absPath = resolveRelativePath(docDir, decoded);
  return `crystal-asset://local?path=${encodeURIComponent(absPath)}`;
}

export function fromLocalAssetUrl(src: string, docPath: string | null): string {
  const trimmed = src.trim();
  if (!trimmed.startsWith('crystal-asset://')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const absTarget = parsed.searchParams.get('path');
    if (!absTarget) return trimmed;
    if (!docPath) return absTarget;
    const docDir = dirNameAny(docPath).replace(/\\/g, '/');
    const normTarget = absTarget.replace(/\\/g, '/');
    if (docDir && normTarget.startsWith(`${docDir}/`)) {
      const rel = normTarget.slice(docDir.length + 1);
      return `./${rel}`;
    }
    return absTarget;
  } catch {
    return trimmed;
  }
}

export function preprocessMarkdown(md: string): string {
  const parts = md.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      // Support both [[target|label]] and [[target]]
      let out = part.replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, (_m, target, label) => {
        const cleanTarget = String(target).trim();
        const cleanLabel = String(label).trim();
        return `<a href="#crystal-wiki-${escapeHtml(cleanTarget)}" data-wiki-target="${escapeHtml(cleanTarget)}">${escapeHtml(cleanLabel)}</a>`;
      });
      out = out.replace(/\[\[([^|\]]+)\]\]/g, (_m, target) => {
        const cleanTarget = String(target).trim();
        return `<a href="#crystal-wiki-${escapeHtml(cleanTarget)}" data-wiki-target="${escapeHtml(cleanTarget)}">${escapeHtml(cleanTarget)}</a>`;
      });
      out = out.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
      return out;
    })
    .join('');
}

export function sanitizeHtml(rawHtml: string): string {
  const purifier = getDOMPurify();
  if (!purifier) return rawHtml;
  return purifier.sanitize(rawHtml, {
    ADD_TAGS: ['mark', 'input'],
    ADD_ATTR: ['data-wiki-target', 'data-md-src', 'data-type', 'data-checked', 'type', 'checked', 'disabled'],
    ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|crystal-asset|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });
}

export function markdownToHtml(md: string, forTiptap = false, docPath: string | null = null): string {
  const rawHtml = marked.parse(preprocessMarkdown(md || ''), { gfm: true, breaks: false }) as string;
  const safeHtml = sanitizeHtml(rawHtml);
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') return safeHtml;

  const doc = new DOMParser().parseFromString(safeHtml, 'text/html');

  // Rewrite relative image paths to crystal-asset:// while preserving original src in data-md-src
  const imgs = Array.from(doc.body.querySelectorAll('img'));
  for (const img of imgs) {
    const rawSrc = img.getAttribute('src') || '';
    if (!rawSrc) continue;
    img.setAttribute('data-md-src', rawSrc);
    if (!/^(https?:|data:|blob:|crystal-asset:)/i.test(rawSrc)) {
      img.setAttribute('src', toLocalAssetUrl(rawSrc, docPath));
    }
  }

  // Transform GFM checkboxes into Tiptap taskList / static task-list markup
  const lists = Array.from(doc.body.querySelectorAll('ul'));
  for (const ul of lists) {
    const directLis = Array.from(ul.children).filter((c) => c.tagName === 'LI');
    const isTaskList = directLis.some((li) =>
      li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]')
    );
    if (!isTaskList) continue;
    if (forTiptap) {
      ul.setAttribute('data-type', 'taskList');
    } else {
      ul.classList.add('task-list');
    }
    for (const li of directLis) {
      const cb = li.querySelector(
        ':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]'
      ) as HTMLInputElement | null;
      if (!cb) continue;
      const checked = cb.hasAttribute('checked');
      if (forTiptap) {
        cb.remove();
        li.setAttribute('data-type', 'taskItem');
        li.setAttribute('data-checked', checked ? 'true' : 'false');
        const label = doc.createElement('label');
        const input = doc.createElement('input');
        input.type = 'checkbox';
        if (checked) input.setAttribute('checked', 'checked');
        label.appendChild(input);
        const div = doc.createElement('div');
        while (li.firstChild) div.appendChild(li.firstChild);
        li.appendChild(label);
        li.appendChild(div);
      } else {
        cb.disabled = true;
      }
    }
  }

  return doc.body.innerHTML;
}

export function createTurndown(docPath: string | null = null): TurndownService {
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });

  td.addRule('wikiTargetLink', {
    filter: (node) => {
      if (node.nodeName !== 'A') return false;
      const el = node as HTMLElement;
      return Boolean(
        el.getAttribute('data-wiki-target') || (el.getAttribute('href') || '').startsWith('#crystal-wiki-')
      );
    },
    replacement: (content, node) => {
      const el = node as HTMLElement;
      const href = el.getAttribute('href') || '';
      const target = el.getAttribute('data-wiki-target') || href.replace(/^#crystal-wiki-/, '');
      const label = (content || el.textContent || target).trim();
      if (label === target) return `[[${target}]]`;
      return `[[${target}|${label}]]`;
    },
  });

  td.addRule('localImage', {
    filter: 'img',
    replacement: (_content, node) => {
      const el = node as HTMLElement;
      const alt = (el.getAttribute('alt') || '').replace(/[\[\]]/g, '');
      const mdSrc = el.getAttribute('data-md-src');
      const rawSrc = el.getAttribute('src') || '';
      const resolvedSrc = mdSrc || fromLocalAssetUrl(rawSrc, docPath);
      return resolvedSrc ? `![${alt}](${resolvedSrc})` : '';
    },
  });

  td.addRule('highlight', {
    filter: 'mark',
    replacement: (content) => `==${content}==`,
  });

  td.addRule('strikethrough', {
    filter: ['del', 's'],
    replacement: (content) => `~~${content}~~`,
  });

  td.addRule('taskList', {
    filter: (node) => node.nodeName === 'UL' && (node as HTMLElement).getAttribute('data-type') === 'taskList',
    replacement: (content) => `\n${content}\n`,
  });

  td.addRule('taskListItem', {
    filter: (node) => node.nodeName === 'LI' && (node as HTMLElement).getAttribute('data-type') === 'taskItem',
    replacement: (content, node) => {
      const checked = (node as HTMLElement).getAttribute('data-checked') === 'true';
      const clean = content.replace(/^\n+|\n+$/g, '').replace(/\n+/g, '\n  ');
      return `- [${checked ? 'x' : ' '}] ${clean}\n`;
    },
  });

  td.addRule('gfmTable', {
    filter: 'table',
    replacement: (_content, node) => {
      const table = node as HTMLTableElement;
      const rows = Array.from(table.querySelectorAll('tr'));
      if (rows.length === 0) return '';
      const matrix = rows.map((tr) =>
        Array.from(tr.children).map((cell) =>
          (cell.textContent || '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
        )
      );
      const colCount = Math.max(1, ...matrix.map((r) => r.length));
      const padRow = (r: string[]) => {
        const copy = [...r];
        while (copy.length < colCount) copy.push('');
        return `| ${copy.join(' | ')} |`;
      };
      const header = padRow(matrix[0]);
      const sep = `| ${Array(colCount).fill('---').join(' | ')} |`;
      const body = matrix.slice(1).map(padRow);
      return `\n${[header, sep, ...body].join('\n')}\n\n`;
    },
  });

  return td;
}

export function htmlToMarkdown(html: string, docPath: string | null = null): string {
  return createTurndown(docPath).turndown(html);
}

export function extractMarkdownHeadings(md: string): OutlineHeadingItem[] {
  const lines = md.split('\n');
  const items: OutlineHeadingItem[] = [];
  let inFence = false;
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    } else if (!inFence) {
      const match = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
      if (match) {
        items.push({
          index: items.length,
          level: match[1].length,
          text: match[2].trim(),
          lineIndex: i,
          charOffset: offset,
        });
      }
    }
    offset += line.length + 1;
  }
  return items;
}

export function extractForwardLinks(md: string): ForwardLinkItem[] {
  const found: ForwardLinkItem[] = [];
  const seen = new Set<string>();
  const stripped = md.replace(/```[\s\S]*?```/g, '');

  const wikiRe = /\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wikiRe.exec(stripped)) !== null) {
    const target = m[1].trim();
    const label = (m[2] || m[1]).trim();
    const key = `wiki:${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ kind: 'wiki', target, label });
  }

  const mdLinkRe = /(?<!!)\[([^\]]+)\]\(([^)]+)\)/g;
  while ((m = mdLinkRe.exec(stripped)) !== null) {
    const label = m[1].trim();
    const href = m[2].trim();
    if (/^(https?:|mailto:|#)/i.test(href)) continue;
    if (!/\.(md|markdown|mdown|mkd|mkdn)(?:$|[#?])/i.test(href)) continue;
    const target = href.split('#')[0].split('?')[0];
    const key = `file:${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ kind: 'file', target, label });
  }

  return found;
}

export function countMarkdownStats(md: string): { chars: number; words: number; lines: number } {
  const text = md || '';
  const lines = text ? text.split('\n').length : 0;
  const chars = text.replace(/\s+/g, '').length;
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latinWords = (text.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
  return { chars, words: cjk + latinWords, lines };
}

export function buildExportHtmlDocument(title: string, md: string, isDark = false): string {
  const rendered = markdownToHtml(md, false, null);
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<style>
  :root {
    color-scheme: ${isDark ? 'dark' : 'light'};
  }
  body {
    margin: 0;
    padding: 40px 24px 64px;
    font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Segoe UI', system-ui, sans-serif;
    background: ${isDark ? '#0f0f11' : '#ffffff'};
    color: ${isDark ? '#ededef' : '#18181b'};
    line-height: 1.75;
  }
  main {
    max-width: 780px;
    margin: 0 auto;
  }
  h1, h2, h3, h4 { line-height: 1.35; margin: 1.3em 0 0.5em; }
  h1 { font-size: 1.75rem; border-bottom: 1px solid ${isDark ? '#27272c' : '#e8e8eb'}; padding-bottom: 0.35em; }
  h2 { font-size: 1.35rem; }
  h3 { font-size: 1.12rem; }
  blockquote {
    margin: 0.8rem 0;
    padding: 0.4rem 0.9rem;
    border-left: 3px solid ${isDark ? '#34343a' : '#d6d6db'};
    background: ${isDark ? '#1d1d21' : '#fafafa'};
    color: ${isDark ? '#d1d1d6' : '#52525b'};
  }
  code {
    font-family: 'SF Mono', ui-monospace, Menlo, Consolas, monospace;
    background: ${isDark ? '#242428' : '#f4f4f5'};
    padding: 0.12rem 0.35rem;
    border-radius: 4px;
    font-size: 0.88em;
  }
  pre {
    background: #18181b;
    color: #e8e8eb;
    padding: 0.85rem 1rem;
    border-radius: 8px;
    overflow-x: auto;
  }
  pre code { background: transparent; color: inherit; padding: 0; }
  table { border-collapse: collapse; width: 100%; margin: 1rem 0; font-size: 0.92rem; }
  th, td { border: 1px solid ${isDark ? '#34343a' : '#e8e8eb'}; padding: 0.45rem 0.65rem; text-align: left; }
  th { background: ${isDark ? '#242428' : '#fafafa'}; }
  mark { background: #fef08a; color: #713f12; padding: 0.05rem 0.25rem; border-radius: 3px; }
  img { max-width: 100%; border-radius: 8px; }
  ul.task-list { list-style: none; padding-left: 0.2rem; }
  hr { border: none; border-top: 1px solid ${isDark ? '#34343a' : '#e8e8eb'}; margin: 1.5rem 0; }
</style>
</head>
<body>
  <main>${rendered}</main>
</body>
</html>`;
}
