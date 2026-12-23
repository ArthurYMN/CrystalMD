import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyFormatPainterSnapshot,
  continueMarkdownListOnEnter,
  describeFormatPainterSnapshot,
  detectActiveMarkdownFormats,
  extractFormatPainterSnapshot,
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
  stripInlineFormattingMarkers,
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

test('extractFormatPainterSnapshot distinguishes no_selection, no_format, inline, and block formats', () => {
  const doc = [
    '## **标题加粗**',
    '普通文字 ***粗斜*** ==高亮== ~~删除~~ `code`',
    '- [ ] 待办项',
    '- 无序项',
    '1. 有序项',
    '> 引用',
    '```ts',
    'const a = 1;',
    '```',
  ].join('\n');

  // Collapsed cursor inside heading / bold must report no_selection
  assert.deepEqual(extractFormatPainterSnapshot(doc, 0, 0), { ok: false, reason: 'no_selection' });
  const boldWord = doc.indexOf('标题加粗');
  assert.deepEqual(extractFormatPainterSnapshot(doc, boldWord, boldWord), { ok: false, reason: 'no_selection' });

  // Selecting plain text with no formatting reports no_format
  const plainIdx = doc.indexOf('普通文字');
  assert.deepEqual(extractFormatPainterSnapshot(doc, plainIdx, plainIdx + 4), { ok: false, reason: 'no_format' });

  // Selecting heading line with inline bold captures both heading and bold
  const line1End = doc.indexOf('\n');
  const hCap = extractFormatPainterSnapshot(doc, 0, line1End);
  assert.ok(hCap.ok);
  assert.equal(hCap.snapshot.heading, 'h2');
  assert.equal(hCap.snapshot.bold, true);
  assert.equal(describeFormatPainterSnapshot(hCap.snapshot), 'H2 二级标题 + 加粗');

  // Inline bold+italic (including surrounding ***)
  const biIdx = doc.indexOf('***粗斜***');
  const biCap = extractFormatPainterSnapshot(doc, biIdx, biIdx + '***粗斜***'.length);
  assert.ok(biCap.ok);
  assert.equal(biCap.snapshot.bold, true);
  assert.equal(biCap.snapshot.italic, true);
  assert.equal(describeFormatPainterSnapshot(biCap.snapshot), '加粗 + 斜体');

  // Highlight, strike, inline code
  const hlIdx = doc.indexOf('高亮');
  const hlCap = extractFormatPainterSnapshot(doc, hlIdx, hlIdx + 2);
  assert.ok(hlCap.ok && hlCap.snapshot.highlight);

  const delIdx = doc.indexOf('删除');
  const delCap = extractFormatPainterSnapshot(doc, delIdx, delIdx + 2);
  assert.ok(delCap.ok && delCap.snapshot.strike);

  const codeIdx = doc.indexOf('code');
  const codeCap = extractFormatPainterSnapshot(doc, codeIdx, codeIdx + 4);
  assert.ok(codeCap.ok && codeCap.snapshot.code && !codeCap.snapshot.bold);

  // Block formats: task / bullet / ordered / quote / codeBlock
  const taskIdx = doc.indexOf('待办项');
  const taskCap = extractFormatPainterSnapshot(doc, taskIdx, taskIdx + 3);
  assert.ok(taskCap.ok && taskCap.snapshot.listType === 'task');

  const ulIdx = doc.indexOf('无序项');
  const ulCap = extractFormatPainterSnapshot(doc, ulIdx, ulIdx + 3);
  assert.ok(ulCap.ok && ulCap.snapshot.listType === 'bullet');

  const olIdx = doc.indexOf('有序项');
  const olCap = extractFormatPainterSnapshot(doc, olIdx, olIdx + 3);
  assert.ok(olCap.ok && olCap.snapshot.listType === 'ordered');

  const qIdx = doc.indexOf('引用');
  const qCap = extractFormatPainterSnapshot(doc, qIdx, qIdx + 2);
  assert.ok(qCap.ok && qCap.snapshot.blockquote);

  const cbIdx = doc.indexOf('const a');
  const cbCap = extractFormatPainterSnapshot(doc, cbIdx, cbIdx + 7);
  assert.ok(cbCap.ok && cbCap.snapshot.codeBlock);
  assert.equal(describeFormatPainterSnapshot(cbCap.snapshot), '代码块');
});

test('applyFormatPainterSnapshot applies inline and block formats and preserves CrystalMD wikilinks', () => {
  // Strip inline formatting while preserving [[target|label]] and [[target]]
  assert.equal(stripInlineFormattingMarkers('**粗** [[设计稿|UI]] [[纯双链]]'), '粗 [[设计稿|UI]] [[纯双链]]');

  // Replace existing bold with italic (expand outer markers)
  const italicCap = extractFormatPainterSnapshot('*源*', 1, 2);
  assert.ok(italicCap.ok);
  const replaced = applyFormatPainterSnapshot('前 **hello** 后', 4, 9, italicCap.snapshot);
  assert.equal(replaced.text, '前 *hello* 后');

  // Preserve links and whitespace when applying inline format
  const hlCap = extractFormatPainterSnapshot('==亮==', 2, 3);
  assert.ok(hlCap.ok);
  const withLink = applyFormatPainterSnapshot('查看 [文档](https://a.com) ', 0, 23, hlCap.snapshot);
  assert.equal(withLink.text, '==查看 [文档](https://a.com)== ');

  // Multi-line inline format preserves leading block prefixes
  const multiInline = applyFormatPainterSnapshot('## 标题\n- 条目', 0, 12, hlCap.snapshot);
  assert.equal(multiInline.text, '## ==标题==\n- ==条目==');

  // Apply block format (heading + bold) via collapsed click
  const h2BoldCap = extractFormatPainterSnapshot('## **源标题**', 0, 11);
  assert.ok(h2BoldCap.ok);
  const toH2Bold = applyFormatPainterSnapshot('普通目标行', 2, 2, h2BoldCap.snapshot);
  assert.equal(toH2Bold.text, '## **普通目标行**');

  // Apply ordered list across multiple lines
  const olCap = extractFormatPainterSnapshot('1. 第一项', 3, 6);
  assert.ok(olCap.ok);
  const toOl = applyFormatPainterSnapshot('- A\n- B', 0, 7, olCap.snapshot);
  assert.equal(toOl.text, '1. A\n2. B');

  // Apply code block across lines
  const cbCap = extractFormatPainterSnapshot('```\nx\n```', 4, 5);
  assert.ok(cbCap.ok);
  const toCb = applyFormatPainterSnapshot('line1\nline2', 0, 11, cbCap.snapshot);
  assert.equal(toCb.text, '```\nline1\nline2\n```');
});
