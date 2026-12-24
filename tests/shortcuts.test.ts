import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectIsMacPlatform,
  formatShortcut,
  isSaveShortcutEvent,
  matchMarkdownShortcut,
} from '../src/renderer/src/utils/shortcuts.js';

test('formatShortcut formats macOS and Windows/Linux shortcuts accurately', () => {
  assert.equal(formatShortcut(true, 'Mod+B'), '⌘B');
  assert.equal(formatShortcut(true, 'Mod+Shift+X'), '⌘⇧X');
  assert.equal(formatShortcut(true, 'Mod+Alt+1'), '⌘⌥1');
  assert.equal(formatShortcut(false, 'Mod+B'), 'Ctrl+B');
  assert.equal(formatShortcut(false, 'Mod+Shift+X'), 'Ctrl+Shift+X');
  assert.equal(formatShortcut(false, 'Mod+Alt+T'), 'Ctrl+Alt+T');
});

test('matchMarkdownShortcut handles inline, block, and macOS Option dead-key codes', () => {
  assert.deepEqual(
    matchMarkdownShortcut({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 'b', code: 'KeyB' }),
    { type: 'bold' }
  );
  assert.deepEqual(
    matchMarkdownShortcut({ metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: 'i', code: 'KeyI' }),
    { type: 'italic' }
  );
  assert.deepEqual(
    matchMarkdownShortcut({ metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: 'H', code: 'KeyH' }),
    { type: 'highlight' }
  );
  assert.deepEqual(
    matchMarkdownShortcut({ metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: '(', code: 'Digit9' }),
    { type: 'taskList' }
  );
  // macOS Option+C produces 'ç' in e.key, must still match via e.code === 'KeyC'
  assert.deepEqual(
    matchMarkdownShortcut({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: true, key: 'ç', code: 'KeyC' }),
    { type: 'codeBlock' }
  );
  assert.deepEqual(
    matchMarkdownShortcut({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: true, key: '¡', code: 'Digit1' }),
    { type: 'heading', level: 1 }
  );
  assert.deepEqual(
    matchMarkdownShortcut({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: true, key: '†', code: 'KeyT' }),
    { type: 'table' }
  );
  assert.equal(
    matchMarkdownShortcut({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, key: 'b', code: 'KeyB' }),
    null
  );
});

test('detectIsMacPlatform prioritizes userAgentData.platform with fallbacks', () => {
  assert.equal(detectIsMacPlatform(null), false);
  assert.equal(detectIsMacPlatform({ userAgentData: { platform: 'macOS' }, platform: 'Win32' }), true);
  assert.equal(detectIsMacPlatform({ userAgentData: { platform: 'Windows' }, platform: 'MacIntel' }), false);
  assert.equal(detectIsMacPlatform({ platform: 'MacIntel' }), true);
  assert.equal(detectIsMacPlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }), false);
  assert.equal(detectIsMacPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }), true);
});

test('isSaveShortcutEvent matches Cmd/Ctrl+S, CapsLock, and IME Process+KeyS', () => {
  assert.equal(
    isSaveShortcutEvent({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 's', code: 'KeyS' }),
    true
  );
  assert.equal(
    isSaveShortcutEvent({ metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: 'S', code: 'KeyS' }),
    true
  );
  assert.equal(
    isSaveShortcutEvent({ metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: 'Process', code: 'KeyS' }),
    true
  );
  // Exclude AltGr and Shift combinations
  assert.equal(
    isSaveShortcutEvent({ metaKey: false, ctrlKey: true, shiftKey: false, altKey: true, key: 's', code: 'KeyS' }),
    false
  );
  assert.equal(
    isSaveShortcutEvent({ metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: 's', code: 'KeyS' }),
    false
  );
  assert.equal(
    isSaveShortcutEvent({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, key: 's', code: 'KeyS' }),
    false
  );
});
