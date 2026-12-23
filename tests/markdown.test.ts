import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExportHtmlDocument,
  countMarkdownStats,
  extractForwardLinks,
  extractMarkdownHeadings,
  fromLocalAssetUrl,
  preprocessMarkdown,
  toLocalAssetUrl,
} from '../src/renderer/src/utils/markdown.js';
import {
  buildOutlineTree,
  detectActiveFoldLevel,
  getCollapsedKeysForMaxLevel,
} from '../src/renderer/src/utils/outlineTree.js';

test('preprocessMarkdown converts wikilinks and highlights outside code fences', () => {
  const input = [
    '参考 [[架构设计|系统架构]] 与 [[开发规范]]，这是 ==重点内容==。',
    '',
    '```md',
    '[[不要转换|代码块里]] ==也不转换==',
    '```',
  ].join('\n');

  const out = preprocessMarkdown(input);
  assert.match(out, /data-wiki-target="架构设计">系统架构<\/a>/);
  assert.match(out, /data-wiki-target="开发规范">开发规范<\/a>/);
  assert.match(out, /<mark>重点内容<\/mark>/);
  assert.match(out, /\[\[不要转换\|代码块里\]\] ==也不转换==/);
});

test('local asset URL round-trip preserves relative ./assets/ path', () => {
  const docPath = '/Users/arthur/Notes/sub/guide.md';
  const url = toLocalAssetUrl('./assets/diagram-01.png', docPath);
  assert.equal(url, 'crystal-asset://local?path=%2FUsers%2Farthur%2FNotes%2Fsub%2Fassets%2Fdiagram-01.png');
  const restored = fromLocalAssetUrl(url, docPath);
  assert.equal(restored, './assets/diagram-01.png');
});

test('extractMarkdownHeadings & outlineTree build nested structure accurately', () => {
  const md = [
    '# 一级标题',
    '```ts',
    '# 代码块注释不是标题',
    '```',
    '## 二级标题 A',
    '### 三级标题 A1',
    '## 二级标题 B',
  ].join('\n');

  const headings = extractMarkdownHeadings(md);
  assert.equal(headings.length, 4);
  assert.deepEqual(
    headings.map((h) => [h.level, h.text]),
    [
      [1, '一级标题'],
      [2, '二级标题 A'],
      [3, '三级标题 A1'],
      [2, '二级标题 B'],
    ]
  );

  const tree = buildOutlineTree(headings);
  assert.equal(tree.roots.length, 1);
  assert.equal(tree.roots[0].descendantCount, 3);
  const collapsedH2 = getCollapsedKeysForMaxLevel(tree.allNodes, 2);
  assert.equal(detectActiveFoldLevel(tree.collapsibleNodes, tree.parentLevels, collapsedH2), 2);
});

test('extractForwardLinks and countMarkdownStats parse links and CJK/Latin words', () => {
  const md = 'Hello world 中文测试 [[笔记A|别名]] 和 [参考](./other.md) 与 [外链](https://example.com)';
  const links = extractForwardLinks(md);
  assert.deepEqual(links, [
    { kind: 'wiki', target: '笔记A', label: '别名' },
    { kind: 'file', target: './other.md', label: '参考' },
  ]);
  const stats = countMarkdownStats('Hello world 中文');
  assert.equal(stats.words, 4);
  assert.equal(stats.lines, 1);
});

test('buildExportHtmlDocument includes table alignment CSS rules for center and right columns', () => {
  const html = buildExportHtmlDocument(
    '对齐测试',
    '| 左 | 中 | 右 |\n| :--- | :---: | ---: |\n| A | B | C |'
  );
  assert.match(html, /th\[align="center"\], td\[align="center"\], th\[data-align="center"\], td\[data-align="center"\] \{ text-align: center; \}/);
  assert.match(html, /th\[align="right"\], td\[align="right"\], th\[data-align="right"\], td\[data-align="right"\] \{ text-align: right; \}/);
});
