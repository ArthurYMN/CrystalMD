import assert from 'node:assert/strict';
import test from 'node:test';
import {
  continueMarkdownListOnEnter,
  detectActiveMarkdownFormats,
  findLinkTargetAtOffset,
  getCursorPosition,
  indentMarkdownLines,
  insertBlockSnippet,
  isGfmTableSeparatorLine,
  isSafeImageUrl,
  isSafeLinkUrl,
  parseGfmTableBlock,
  renderSafeInlineMarkdownHtml,
  setHeadingLevel,
  splitGfmTableRow,
  toggleCodeBlock,
  toggleInlineFormat,
  toggleLinePrefix,
} from '../src/renderer/src/utils/markdownSourceTools.js';

test('GFM table helpers parse headers, alignments, escaped pipes, and code spans', () => {
  assert.equal(isGfmTableSeparatorLine('| --- | :---: | ---: |'), true);
  assert.equal(isGfmTableSeparatorLine('| a | b |'), false);

  assert.deepEqual(splitGfmTableRow('| 列1 | `a|b` | x\\|y |'), ['列1', '`a|b`', 'x|y']);

  const parsed = parseGfmTableBlock([
    '| 名称 | 状态 | 进度 |',
    '| :--- | :---: | ---: |',
    '| **CrystalMD** | 完成 | 100% |',
  ]);
  assert.ok(parsed);
  assert.deepEqual(parsed.headers, ['名称', '状态', '进度']);
  assert.deepEqual(parsed.alignments, ['left', 'center', 'right']);
  assert.deepEqual(parsed.rows, [['**CrystalMD**', '完成', '100%']]);
});

test('getCursorPosition tracks line, column, total lines, and multi-line selection', () => {
  const doc = '# 标题\n第二行内容\n第三行';
  const c1 = getCursorPosition(doc, 7, 7);
  assert.deepEqual(c1, {
    line: 2,
    col: 3,
    totalLines: 3,
    selectedChars: 0,
    selectedLines: 1,
  });

  const c2 = getCursorPosition(doc, 5, 12);
  assert.equal(c2.selectedChars, 7);
  assert.equal(c2.selectedLines, 2);

  // Trailing newline at end of selection should not count extra empty line
  const c3 = getCursorPosition(doc, 0, 5);
  assert.equal(c3.selectedLines, 1);
});

test('detectActiveMarkdownFormats detects headings, inline styles, lists, quotes, tables, and code fences', () => {
  const doc = [
    '# 标题 **加粗** `code`',
    '',
    '- [x] 已完成任务',
    '> 引用',
    '| 列1 | 列2 |',
    '| --- | --- |',
    '| A | B |',
    '```ts',
    '# 不是标题 **不是加粗**',
    '```',
  ].join('\n');

  const hFmt = detectActiveMarkdownFormats(doc, 8, 8);
  assert.equal(hFmt.heading, 'h1');
  assert.equal(hFmt.bold, true);
  assert.equal(hFmt.code, false);

  const codeIdx = doc.indexOf('code');
  assert.equal(detectActiveMarkdownFormats(doc, codeIdx + 1, codeIdx + 1).code, true);

  const taskIdx = doc.indexOf('已完成');
  assert.equal(detectActiveMarkdownFormats(doc, taskIdx, taskIdx).taskList, true);

  const quoteIdx = doc.indexOf('引用');
  assert.equal(detectActiveMarkdownFormats(doc, quoteIdx, quoteIdx).blockquote, true);

  const tableIdx = doc.indexOf('| A |');
  assert.equal(detectActiveMarkdownFormats(doc, tableIdx + 2, tableIdx + 2).table, true);

  const fenceBodyIdx = doc.indexOf('不是标题');
  const fenceFmt = detectActiveMarkdownFormats(doc, fenceBodyIdx, fenceBodyIdx);
  assert.equal(fenceFmt.codeBlock, true);
  assert.equal(fenceFmt.heading, 'p');
  assert.equal(fenceFmt.bold, false);
});

test('toggleInlineFormat handles wrap, outer unwrap, inner unwrap, and collapsed cursor inside span', () => {
  const wrapped = toggleInlineFormat('hello world', 6, 11, '**', '加粗');
  assert.equal(wrapped.text, 'hello **world**');
  assert.equal(wrapped.selectionStart, 8);
  assert.equal(wrapped.selectionEnd, 13);

  const outerUnwrap = toggleInlineFormat(wrapped.text, 8, 13, '**', '加粗');
  assert.equal(outerUnwrap.text, 'hello world');

  const innerUnwrap = toggleInlineFormat('hello ==world==', 6, 15, '==', '高亮');
  assert.equal(innerUnwrap.text, 'hello world');

  const cursorUnwrap = toggleInlineFormat('hello *world*', 9, 9, '*', '斜体');
  assert.equal(cursorUnwrap.text, 'hello world');
});

test('setHeadingLevel, toggleLinePrefix, toggleCodeBlock, and insertBlockSnippet work cleanly', () => {
  const h2 = setHeadingLevel('标题', 0, 2, 'h2');
  assert.equal(h2.text, '## 标题');
  const backP = setHeadingLevel(h2.text, 3, 3, 'h2');
  assert.equal(backP.text, '标题');

  const ul = toggleLinePrefix('甲\n乙', 0, 3, 'bullet');
  assert.equal(ul.text, '- 甲\n- 乙');
  const ol = toggleLinePrefix(ul.text, 0, ul.text.length, 'ordered');
  assert.equal(ol.text, '1. 甲\n2. 乙');
  const cleared = toggleLinePrefix(ol.text, 0, ol.text.length, 'ordered');
  assert.equal(cleared.text, '甲\n乙');

  const fenced = toggleCodeBlock('const a = 1;', 0, 12);
  assert.equal(fenced.text, '```\nconst a = 1;\n```');
  const unfenced = toggleCodeBlock(fenced.text, 6, 6);
  assert.equal(unfenced.text, 'const a = 1;');

  const hr = insertBlockSnippet('前文', 2, 2, '---');
  assert.equal(hr.text, '前文\n---\n');
});

test('indentMarkdownLines and continueMarkdownListOnEnter support lists, tasks, and quotes', () => {
  const single = indentMarkdownLines('abc', 1, 1, 'indent');
  assert.equal(single.text, 'a  bc');

  const listIndent = indentMarkdownLines('- item', 4, 4, 'indent');
  assert.equal(listIndent.text, '  - item');

  const multiOut = indentMarkdownLines('  a\n  b', 0, 7, 'outdent');
  assert.equal(multiOut.text, 'a\nb');

  assert.equal(continueMarkdownListOnEnter('- [x] 任务A', 9)?.text, '- [x] 任务A\n- [ ] ');
  assert.equal(continueMarkdownListOnEnter('* [ ] 任务B', 9)?.text, '* [ ] 任务B\n* [ ] ');
  assert.equal(continueMarkdownListOnEnter('+ [ ] 任务C', 9)?.text, '+ [ ] 任务C\n+ [ ] ');
  assert.equal(continueMarkdownListOnEnter('2. 第二项', 6)?.text, '2. 第二项\n3. ');
  assert.equal(continueMarkdownListOnEnter('- ', 2)?.text, '');
  assert.equal(continueMarkdownListOnEnter('> 引用', 4)?.text, '> 引用\n> ');
});

test('URL safety guards and findLinkTargetAtOffset support CrystalMD wikilinks, relative files, anchors, and URLs', () => {
  assert.equal(isSafeLinkUrl('./doc.md'), true);
  assert.equal(isSafeLinkUrl('notes/sub.md'), true);
  assert.equal(isSafeLinkUrl('#section'), true);
  assert.equal(isSafeLinkUrl('https://example.com'), true);
  assert.equal(isSafeLinkUrl('mailto:a@b.com'), true);
  assert.equal(isSafeLinkUrl('javascript:alert(1)'), false);
  assert.equal(isSafeLinkUrl('data:text/html,hi'), false);

  assert.equal(isSafeImageUrl('./assets/a.png'), true);
  assert.equal(isSafeImageUrl('assets/a.png'), true);
  assert.equal(isSafeImageUrl('crystal-asset://local?path=%2Ftmp%2Fa.png'), true);
  assert.equal(isSafeImageUrl('data:image/png;base64,abc='), true);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);

  const line = '参见 [[设计稿|UI]] 与 [[纯双链]] 和 [文档](./doc.md) 及 [锚点](#概述) 以及 https://example.com/a';
  assert.deepEqual(findLinkTargetAtOffset(line, line.indexOf('设计稿')), {
    kind: 'wiki',
    target: '设计稿',
    label: 'UI',
    from: line.indexOf('[[设计稿|UI]]'),
    to: line.indexOf('[[设计稿|UI]]') + '[[设计稿|UI]]'.length,
  });
  assert.equal(findLinkTargetAtOffset(line, line.indexOf('纯双链'))?.kind, 'wiki');
  assert.equal(findLinkTargetAtOffset(line, line.indexOf('纯双链'))?.target, '纯双链');
  assert.equal(findLinkTargetAtOffset(line, line.indexOf('文档'))?.kind, 'file');
  assert.equal(findLinkTargetAtOffset(line, line.indexOf('文档'))?.target, './doc.md');
  assert.equal(findLinkTargetAtOffset(line, line.indexOf('锚点'))?.kind, 'anchor');
  assert.equal(findLinkTargetAtOffset(line, line.indexOf('锚点'))?.target, '概述');
  assert.equal(findLinkTargetAtOffset(line, line.indexOf('https://'))?.kind, 'external');
});

test('renderSafeInlineMarkdownHtml escapes XSS and renders CrystalMD wikilinks and inline marks', () => {
  const html = renderSafeInlineMarkdownHtml(
    '**粗体** ==高亮== `<b>code</b>` [[架构文档|架构]] [本地](./a.md) [外链](https://example.com) <script>x</script>'
  );
  assert.match(html, /<strong>粗体<\/strong>/);
  assert.match(html, /<mark>高亮<\/mark>/);
  assert.match(html, /<code>&lt;b&gt;code&lt;\/b&gt;<\/code>/);
  assert.match(html, /data-wiki-target="架构文档" class="cm-md-wikilink">架构<\/a>/);
  assert.match(html, /data-local-file="\.\/a\.md" class="cm-md-link">本地<\/a>/);
  assert.match(html, /href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer"/);
  assert.ok(!html.includes('<script>'));
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
});
