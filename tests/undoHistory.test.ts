import assert from 'node:assert/strict';
import test from 'node:test';
import { SplitUndoManager } from '../src/renderer/src/utils/undoHistory.js';

test('SplitUndoManager records forced snapshots and restores content with selection', () => {
  const mgr = new SplitUndoManager(50, 400);
  assert.equal(mgr.canUndo(), false);
  assert.equal(mgr.canRedo(), false);

  mgr.recordChange(
    { content: 'hello', selectionStart: 5, selectionEnd: 5 },
    { content: '**hello**', selectionStart: 2, selectionEnd: 7 },
    true
  );
  assert.equal(mgr.canUndo(), true);
  assert.equal(mgr.canRedo(), false);

  const undone = mgr.undo({ content: '**hello**', selectionStart: 2, selectionEnd: 7 });
  assert.deepEqual(undone, { content: 'hello', selectionStart: 5, selectionEnd: 5 });
  assert.equal(mgr.canUndo(), false);
  assert.equal(mgr.canRedo(), true);

  const redone = mgr.redo({ content: 'hello', selectionStart: 5, selectionEnd: 5 });
  assert.deepEqual(redone, { content: '**hello**', selectionStart: 2, selectionEnd: 7 });
  assert.equal(mgr.canUndo(), true);
  assert.equal(mgr.canRedo(), false);
});

test('SplitUndoManager coalesces rapid single-character edits within window and separates forced edits', () => {
  const mgr = new SplitUndoManager(50, 1000);
  mgr.recordChange(
    { content: '', selectionStart: 0, selectionEnd: 0 },
    { content: 'a', selectionStart: 1, selectionEnd: 1 },
    false
  );
  mgr.recordChange(
    { content: 'a', selectionStart: 1, selectionEnd: 1 },
    { content: 'ab', selectionStart: 2, selectionEnd: 2 },
    false
  );
  mgr.recordChange(
    { content: 'ab', selectionStart: 2, selectionEnd: 2 },
    { content: 'abc', selectionStart: 3, selectionEnd: 3 },
    false
  );
  // Rapid typing coalesces into one entry pointing back to ''
  assert.deepEqual(mgr.undo({ content: 'abc', selectionStart: 3, selectionEnd: 3 }), {
    content: '',
    selectionStart: 0,
    selectionEnd: 0,
  });
  assert.equal(mgr.canUndo(), false);

  // Forced change creates a separate step even inside coalesce window
  mgr.recordChange(
    { content: 'abc', selectionStart: 3, selectionEnd: 3 },
    { content: 'abc\n', selectionStart: 4, selectionEnd: 4 },
    true
  );
  mgr.recordChange(
    { content: 'abc\n', selectionStart: 4, selectionEnd: 4 },
    { content: 'abc\n**d**', selectionStart: 8, selectionEnd: 8 },
    true
  );
  assert.equal(mgr.undo({ content: 'abc\n**d**', selectionStart: 8, selectionEnd: 8 })?.content, 'abc\n');
  assert.equal(mgr.undo({ content: 'abc\n', selectionStart: 4, selectionEnd: 4 })?.content, 'abc');
});

test('SplitUndoManager clears redo stack on new edit and enforces maxEntries', () => {
  const mgr = new SplitUndoManager(3, 0);
  mgr.recordChange({ content: '0', selectionStart: 1, selectionEnd: 1 }, { content: '1', selectionStart: 1, selectionEnd: 1 }, true);
  mgr.recordChange({ content: '1', selectionStart: 1, selectionEnd: 1 }, { content: '2', selectionStart: 1, selectionEnd: 1 }, true);
  mgr.recordChange({ content: '2', selectionStart: 1, selectionEnd: 1 }, { content: '3', selectionStart: 1, selectionEnd: 1 }, true);
  mgr.recordChange({ content: '3', selectionStart: 1, selectionEnd: 1 }, { content: '4', selectionStart: 1, selectionEnd: 1 }, true);

  // Oldest ('0') dropped due to maxEntries = 3
  assert.equal(mgr.undo({ content: '4', selectionStart: 1, selectionEnd: 1 })?.content, '3');
  assert.equal(mgr.undo({ content: '3', selectionStart: 1, selectionEnd: 1 })?.content, '2');
  assert.equal(mgr.undo({ content: '2', selectionStart: 1, selectionEnd: 1 })?.content, '1');
  assert.equal(mgr.canUndo(), false);

  // New edit clears redo stack
  assert.equal(mgr.canRedo(), true);
  mgr.recordChange({ content: '1', selectionStart: 1, selectionEnd: 1 }, { content: 'X', selectionStart: 1, selectionEnd: 1 }, true);
  assert.equal(mgr.canRedo(), false);
  mgr.reset();
  assert.equal(mgr.canUndo(), false);
  assert.equal(mgr.canRedo(), false);
});
