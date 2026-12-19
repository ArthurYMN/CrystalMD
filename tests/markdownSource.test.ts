import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeMarkdownSource,
  computeEnterContinuation,
  computeTabIndent,
  detectSourceFormatState,
  findLinkAtOffset,
  insertBlockText,
  pmPosToRawOffset,
  rawOffsetToPmPos,
  setLineHeading,
  toggleInlineWrap,
  toggleLinePrefix,
} from '../src/renderer/src/utils/markdownSource.js';

test('analyzeMarkdownSource classifies ATX headings H1-H6, empty heading, and ignores #tag', () => {
  const lines = [
    '# 一级标题',
    '## 二级标题 **加粗**',
    '###### 六级标题',
    '# ',
    '#tag不是标题',
    '普通段落',
  ];
  const res = analyzeMarkdownSource(lines);
  assert.equal(res[0].headingLevel, 1);
  assert.match(res[0].blockClass, /lj-src-h1/);
  assert.ok(res[0].tokens.some((t) => t.className.includes('lj-src-heading-mark') && t.from === 0 && t.to === 2));

  assert.equal(res[1].headingLevel, 2);
  assert.ok(res[1].tokens.some((t) => t.className.includes('lj-src-bold')));

  assert.equal(res[2].headingLevel, 6);
  assert.equal(res[3].headingLevel, 1);
  assert.equal(res[4].headingLevel, 0);
  assert.equal(res[5].headingLevel, 0);
});

test('analyzeMarkdownSource tokenizes inline styles and protects inline code and snake_case', () => {
  const line = '普通 **加粗** *斜体* ***粗斜*** ~~删除~~ ==高亮== `**不是加粗**` snake_case_var';
  const [res] = analyzeMarkdownSource([line]);
  const textOf = (cls: string) =>
    res.tokens.filter((t) => t.className.includes(cls)).map((t) => line.slice(t.from, t.to));

  assert.deepEqual(textOf('lj-src-bold').filter((s) => s === '加粗'), ['加粗']);
  assert.ok(textOf('lj-src-italic').includes('斜体'));
  assert.ok(textOf('lj-src-bold-italic').includes('粗斜'));
  assert.ok(textOf('lj-src-strike').includes('删除'));
  assert.ok(textOf('lj-src-highlight').includes('高亮'));
  assert.ok(textOf('lj-src-inline-code').includes('**不是加粗**'));
  // snake_case_var must NOT trigger italic
  assert.ok(!res.tokens.some((t) => line.slice(t.from, t.to).includes('case')));
});

test('analyzeMarkdownSource handles fenced code blocks, blockquotes, lists, tasks, links, hr, and tables', () => {
  const lines = [
    '```ts',
    '# 代码里不是标题 **也不是加粗**',
    '```',
    '> 引用内容',
    '- 无序项',
    '1. 有序项',
    '- [ ] 待办项',
    '- [x] 已完成项',
    '查看 [[架构文档|架构]] 与 [官网](https://example.com) 及 ![图](./a.png)',
    '---',
    '| 列1 | 列2 |',
    '| --- | --- |',
    '| 值1 | **值2** |',
  ];
  const res = analyzeMarkdownSource(lines);

  // Code fence
  assert.equal(res[0].inCodeFence, true);
  assert.equal(res[0].fenceRole, 'start');
  assert.ok(res[0].tokens.some((t) => t.className.includes('lj-src-fence-lang')));
  assert.equal(res[1].inCodeFence, true);
  assert.equal(res[1].headingLevel, 0);
  assert.equal(res[1].tokens.length, 0);
  assert.equal(res[2].inCodeFence, true);
  assert.equal(res[2].fenceRole, 'end');

  // Blockquote & lists
  assert.equal(res[3].blockquoteDepth, 1);
  assert.match(res[3].blockClass, /lj-src-blockquote/);
  assert.equal(res[4].listKind, 'bullet');
  assert.equal(res[5].listKind, 'ordered');
  assert.equal(res[6].listKind, 'task-unchecked');
  assert.equal(res[7].listKind, 'task-checked');
  assert.ok(res[7].tokens.some((t) => t.className.includes('lj-src-task-checked-text')));

  // Links & images
  assert.ok(res[8].tokens.some((t) => t.className.includes('lj-src-wikilink')));
  assert.ok(res[8].tokens.some((t) => t.className.includes('lj-src-link-text')));
  assert.ok(res[8].tokens.some((t) => t.className.includes('lj-src-image-alt')));

  // HR & Table
  assert.match(res[9].blockClass, /lj-src-hr/);
  assert.match(res[10].blockClass, /lj-src-table-header/);
  assert.match(res[11].blockClass, /lj-src-table-sep/);
  assert.match(res[12].blockClass, /lj-src-table-row/);
  assert.ok(res[12].tokens.some((t) => t.className.includes('lj-src-bold')));
});

test('rawOffsetToPmPos and pmPosToRawOffset round-trip accurately across empty lines and CJK', () => {
  const lines = ['# 中文标题', '', 'hello world', '末行✨'];
  const full = lines.join('\n');
  for (let offset = 0; offset <= full.length; offset++) {
    const pmPos = rawOffsetToPmPos(lines, offset);
    const back = pmPosToRawOffset(lines, pmPos);
    assert.equal(back, offset, `offset=${offset} pmPos=${pmPos} back=${back}`);
  }
});

test('toggleInlineWrap wraps and unwraps surrounding or included markers cleanly', () => {
  const wrapped = toggleInlineWrap('hello world', 6, 11, '**', '**', '加粗');
  assert.equal(wrapped.content, 'hello **world**');
  assert.equal(wrapped.start, 8);
  assert.equal(wrapped.end, 13);

  const unwrappedOuter = toggleInlineWrap(wrapped.content, wrapped.start, wrapped.end, '**', '**', '加粗');
  assert.equal(unwrappedOuter.content, 'hello world');
  assert.equal(unwrappedOuter.start, 6);
  assert.equal(unwrappedOuter.end, 11);

  const unwrappedInner = toggleInlineWrap('hello ==world==', 6, 15, '==', '==', '高亮');
  assert.equal(unwrappedInner.content, 'hello world');
  assert.equal(unwrappedInner.start, 6);
  assert.equal(unwrappedInner.end, 11);
});

test('setLineHeading, toggleLinePrefix, and insertBlockText behave smartly', () => {
  const h1 = setLineHeading('标题文本', 0, 4, 1, true);
  assert.equal(h1.content, '# 标题文本');
  const h1Off = setLineHeading(h1.content, 2, 2, 1, true);
  assert.equal(h1Off.content, '标题文本');

  const bulleted = toggleLinePrefix('甲\n乙', 0, 3, 'bullet');
  assert.equal(bulleted.content, '- 甲\n- 乙');
  const ordered = toggleLinePrefix(bulleted.content, 0, bulleted.content.length, 'ordered');
  assert.equal(ordered.content, '1. 甲\n2. 乙');
  const cleared = toggleLinePrefix(ordered.content, 0, ordered.content.length, 'ordered');
  assert.equal(cleared.content, '甲\n乙');

  const blocked = insertBlockText('前文', 2, 2, '---');
  assert.equal(blocked.content, '前文\n---\n');
});

test('computeTabIndent handles single cursor and multi-line indent/outdent', () => {
  const single = computeTabIndent('abc', 1, 1, false);
  assert.equal(single.content, 'a  bc');
  assert.equal(single.start, 3);

  const multiIn = computeTabIndent('line1\nline2', 0, 11, false);
  assert.equal(multiIn.content, '  line1\n  line2');
  const multiOut = computeTabIndent(multiIn.content, 0, multiIn.content.length, true);
  assert.equal(multiOut.content, 'line1\nline2');
});

test('computeEnterContinuation handles tasks, lists, quotes, empty exit, and code indentation', () => {
  const taskNext = computeEnterContinuation('- [x] 任务A', 9, false);
  assert.equal(taskNext?.content, '- [x] 任务A\n- [ ] ');

  const olNext = computeEnterContinuation('2. 第二项', 6, false);
  assert.equal(olNext?.content, '2. 第二项\n3. ');

  const emptyExit = computeEnterContinuation('- ', 2, false);
  assert.equal(emptyExit?.content, '');

  const codeIndent = computeEnterContinuation('  const x = 1;', 14, true);
  assert.equal(codeIndent?.content, '  const x = 1;\n  ');
});

test('detectSourceFormatState and findLinkAtOffset report accurate cursor state and links', () => {
  const doc = '# 标题 **加粗**\n\n- [ ] 任务';
  const s1 = detectSourceFormatState(doc, 8, 8);
  assert.equal(s1.heading, 'h1');
  assert.equal(s1.bold, true);
  assert.equal(s1.line, 1);

  const s2 = detectSourceFormatState(doc, doc.length, doc.length);
  assert.equal(s2.heading, 'p');
  assert.equal(s2.taskList, true);
  assert.equal(s2.line, 3);

  const line = '参见 [[设计稿|UI]] 和 [文档](./doc.md) 以及 https://example.com/a';
  assert.deepEqual(findLinkAtOffset(line, 5), { kind: 'wiki', target: '设计稿' });
  assert.deepEqual(findLinkAtOffset(line, 18), { kind: 'file', target: './doc.md' });
  assert.deepEqual(findLinkAtOffset(line, 40), { kind: 'url', target: 'https://example.com/a' });
});
