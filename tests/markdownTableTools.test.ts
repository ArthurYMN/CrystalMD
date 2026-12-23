import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyGfmTableAction,
  findGfmTableAtOffset,
  generateMarkdownTableSnippet,
  getSourceTableState,
  getVisualDisplayWidth,
  navigateGfmTableCell,
} from '../src/renderer/src/utils/markdownTableTools.js';

const SAMPLE_TABLE = [
  '| 姓名 | 角色 | 状态 |',
  '| --- | :---: | ---: |',
  '| 张三 | 研发 | 进行中 |',
  '| 李四 | 产品 | 已完成 |',
].join('\n');

describe('markdownTableTools', () => {
  it('generates clamped GFM table snippets with header and empty body rows', () => {
    const t33 = generateMarkdownTableSnippet(3, 3);
    assert.equal(
      t33,
      '| 列1 | 列2 | 列3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |'
    );

    const clamped = generateMarkdownTableSnippet(99, 0);
    const lines = clamped.split('\n');
    assert.equal(lines.length, 21); // header + sep + 19 body rows
    assert.equal(lines[0], '| 列1 | 列2 | 列3 |');
  });

  it('locates header, separator, body rows and exact columns while ignoring code blocks and escaped pipes', () => {
    const doc = [
      '前文',
      '',
      '```md',
      '| 假表 | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '```',
      '',
      '| 键 | 值 |',
      '| --- | --- |',
      '| a\\|b | `x|y` |',
    ].join('\n');

    // Inside fenced code block -> null
    const fakeOffset = doc.indexOf('| 假表 |');
    assert.equal(findGfmTableAtOffset(doc, fakeOffset + 2), null);

    // Header row, col 1
    const realHeader = doc.indexOf('| 键 | 值 |');
    const hLoc = findGfmTableAtOffset(doc, realHeader + 8);
    assert.ok(hLoc);
    assert.equal(hLoc.rowIndex, 0);
    assert.equal(hLoc.colIndex, 1);

    // Separator line
    const sepIdx = doc.indexOf('| --- | --- |', realHeader);
    const sLoc = findGfmTableAtOffset(doc, sepIdx + 2);
    assert.ok(sLoc);
    assert.equal(sLoc.rowIndex, -1);

    // Body row with escaped pipe and inline code pipe
    const bodyIdx = doc.indexOf('| a\\|b |');
    const col0 = findGfmTableAtOffset(doc, bodyIdx + 3);
    assert.equal(col0?.rowIndex, 1);
    assert.equal(col0?.colIndex, 0);

    const col1 = findGfmTableAtOffset(doc, doc.indexOf('`x|y`') + 2);
    assert.equal(col1?.rowIndex, 1);
    assert.equal(col1?.colIndex, 1);
  });

  it('computes accurate ActiveTableState capability flags for header vs body rows', () => {
    const headerState = getSourceTableState(SAMPLE_TABLE, SAMPLE_TABLE.indexOf('角色'));
    assert.equal(headerState.inTable, true);
    assert.equal(headerState.rowIndex, 0);
    assert.equal(headerState.colIndex, 1);
    assert.equal(headerState.rowCount, 3);
    assert.equal(headerState.colCount, 3);
    assert.equal(headerState.columnAlign, 'center');
    assert.equal(headerState.canAddRowBefore, false);
    assert.equal(headerState.canDeleteRow, false);
    assert.equal(headerState.canAddRowAfter, true);
    assert.equal(headerState.canFormatTable, true);

    const bodyState = getSourceTableState(SAMPLE_TABLE, SAMPLE_TABLE.indexOf('李四'));
    assert.equal(bodyState.rowIndex, 2);
    assert.equal(bodyState.colIndex, 0);
    assert.equal(bodyState.canAddRowBefore, true);
    assert.equal(bodyState.canDuplicateRow, true);
    assert.equal(bodyState.canMoveRowUp, true);
    assert.equal(bodyState.canMoveRowDown, false);
    assert.equal(bodyState.canDeleteRow, true);
    assert.equal(bodyState.canMoveColLeft, false);
    assert.equal(bodyState.canMoveColRight, true);
  });

  it('supports row operations: insert before/after, duplicate, move up/down, delete', () => {
    const posZhang = SAMPLE_TABLE.indexOf('张三');

    const before = applyGfmTableAction(SAMPLE_TABLE, posZhang, posZhang, 'addRowBefore');
    assert.ok(before?.edit);
    assert.equal(
      before.edit.text,
      '| 姓名 | 角色 | 状态 |\n| --- | :---: | ---: |\n|  |  |  |\n| 张三 | 研发 | 进行中 |\n| 李四 | 产品 | 已完成 |'
    );

    const after = applyGfmTableAction(SAMPLE_TABLE, posZhang, posZhang, 'addRowAfter');
    assert.ok(after?.edit);
    assert.equal(
      after.edit.text,
      '| 姓名 | 角色 | 状态 |\n| --- | :---: | ---: |\n| 张三 | 研发 | 进行中 |\n|  |  |  |\n| 李四 | 产品 | 已完成 |'
    );

    const dup = applyGfmTableAction(SAMPLE_TABLE, posZhang, posZhang, 'duplicateRow');
    assert.ok(dup?.edit);
    assert.equal(
      dup.edit.text,
      '| 姓名 | 角色 | 状态 |\n| --- | :---: | ---: |\n| 张三 | 研发 | 进行中 |\n| 张三 | 研发 | 进行中 |\n| 李四 | 产品 | 已完成 |'
    );

    const down = applyGfmTableAction(SAMPLE_TABLE, posZhang, posZhang, 'moveRowDown');
    assert.ok(down?.edit);
    assert.equal(
      down.edit.text,
      '| 姓名 | 角色 | 状态 |\n| --- | :---: | ---: |\n| 李四 | 产品 | 已完成 |\n| 张三 | 研发 | 进行中 |'
    );

    const up = applyGfmTableAction(down.edit.text, down.edit.selectionStart, down.edit.selectionEnd, 'moveRowUp');
    assert.ok(up?.edit);
    assert.equal(up.edit.text, SAMPLE_TABLE);

    const del = applyGfmTableAction(SAMPLE_TABLE, posZhang, posZhang, 'deleteRow');
    assert.ok(del?.edit);
    assert.equal(del.edit.text, '| 姓名 | 角色 | 状态 |\n| --- | :---: | ---: |\n| 李四 | 产品 | 已完成 |');
  });

  it('supports column operations, single-column delete protection, and column alignment', () => {
    const posRole = SAMPLE_TABLE.indexOf('研发');

    const colBefore = applyGfmTableAction(SAMPLE_TABLE, posRole, posRole, 'addColBefore');
    assert.ok(colBefore?.edit);
    assert.ok(colBefore.edit.text.includes('| 姓名 | 列4 | 角色 | 状态 |'));

    const colAfter = applyGfmTableAction(SAMPLE_TABLE, posRole, posRole, 'addColAfter');
    assert.ok(colAfter?.edit);
    assert.ok(colAfter.edit.text.includes('| 姓名 | 角色 | 列4 | 状态 |'));

    const moveRight = applyGfmTableAction(SAMPLE_TABLE, posRole, posRole, 'moveColRight');
    assert.ok(moveRight?.edit);
    assert.ok(moveRight.edit.text.startsWith('| 姓名 | 状态 | 角色 |\n| --- | ---: | :---: |'));

    const moveLeft = applyGfmTableAction(
      moveRight.edit.text,
      moveRight.edit.selectionStart,
      moveRight.edit.selectionEnd,
      'moveColLeft'
    );
    assert.ok(moveLeft?.edit);
    assert.equal(moveLeft.edit.text, SAMPLE_TABLE);

    const delCol = applyGfmTableAction(SAMPLE_TABLE, posRole, posRole, 'deleteCol');
    assert.ok(delCol?.edit);
    assert.equal(delCol.edit.text, '| 姓名 | 状态 |\n| --- | ---: |\n| 张三 | 进行中 |\n| 李四 | 已完成 |');

    // Protect deleting the last remaining column
    const oneCol = '| A |\n| --- |\n| 1 |';
    assert.equal(applyGfmTableAction(oneCol, 2, 2, 'deleteCol'), null);

    // Alignment
    const aligned = applyGfmTableAction(SAMPLE_TABLE, SAMPLE_TABLE.indexOf('姓名'), SAMPLE_TABLE.indexOf('姓名'), 'alignRight');
    assert.ok(aligned?.edit);
    assert.ok(aligned.edit.text.includes('| ---: | :---: | ---: |'));
  });

  it('pretty-formats CJK tables, clears cells, copies Markdown, and deletes tables cleanly', () => {
    assert.equal(getVisualDisplayWidth('中文ab'), 6);

    const messy = '| 名称 | Status |\n| --- | :---: |\n| CrystalMD | ok |';
    const pretty = applyGfmTableAction(messy, 2, 2, 'formatTable');
    assert.ok(pretty?.edit);
    const lines = pretty.edit.text.split('\n');
    // Every line should have identical visual width
    const widths = lines.map((l) => getVisualDisplayWidth(l));
    assert.equal(widths[0], widths[1]);
    assert.equal(widths[1], widths[2]);

    const cleared = applyGfmTableAction(SAMPLE_TABLE, SAMPLE_TABLE.indexOf('张三'), SAMPLE_TABLE.indexOf('张三'), 'clearCell');
    assert.ok(cleared?.edit);
    assert.ok(cleared.edit.text.includes('|  | 研发 | 进行中 |'));

    const copied = applyGfmTableAction(SAMPLE_TABLE, 2, 2, 'copyMarkdown');
    assert.equal(copied?.copiedText, SAMPLE_TABLE);
    assert.equal(copied?.edit, undefined);

    const withContext = `标题\n\n${SAMPLE_TABLE}\n\n尾文`;
    const deleted = applyGfmTableAction(withContext, withContext.indexOf('张三'), withContext.indexOf('张三'), 'deleteTable');
    assert.ok(deleted?.edit);
    assert.equal(deleted.edit.text, '标题\n\n尾文');
  });

  it('navigates cells with Tab/Shift+Tab and appends a new row at the final cell', () => {
    // From last header cell -> skip separator -> first body cell
    const fromHeaderEnd = navigateGfmTableCell(SAMPLE_TABLE, SAMPLE_TABLE.indexOf('状态'), 'next');
    assert.ok(fromHeaderEnd);
    assert.equal(fromHeaderEnd.text, SAMPLE_TABLE);
    assert.equal(fromHeaderEnd.text.slice(fromHeaderEnd.selectionStart, fromHeaderEnd.selectionEnd), '张三');

    // Shift+Tab from first body cell -> skip separator -> last header cell
    const backFromBody = navigateGfmTableCell(SAMPLE_TABLE, SAMPLE_TABLE.indexOf('张三'), 'prev');
    assert.ok(backFromBody);
    assert.equal(backFromBody.text.slice(backFromBody.selectionStart, backFromBody.selectionEnd), '状态');

    // Tab in very last cell -> auto-append new empty row and move caret inside first new cell
    const appended = navigateGfmTableCell(SAMPLE_TABLE, SAMPLE_TABLE.indexOf('已完成'), 'next');
    assert.ok(appended);
    assert.equal(appended.text.split('\n').length, 5);
    assert.ok(appended.text.endsWith('|  |  |  |'));
    const nextState = getSourceTableState(appended.text, appended.selectionStart);
    assert.equal(nextState.rowIndex, 3);
    assert.equal(nextState.colIndex, 0);
  });
});
