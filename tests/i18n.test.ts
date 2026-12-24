import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { UI_COPY, getMenuStrings, normalizeLocale } from '../src/shared/i18n.js';
import { StateStore } from '../src/main/stateStore.js';

test('normalizeLocale defaults to zh-CN and recognizes en variants', () => {
  assert.equal(normalizeLocale(undefined), 'zh-CN');
  assert.equal(normalizeLocale('zh-CN'), 'zh-CN');
  assert.equal(normalizeLocale('en'), 'en');
  assert.equal(normalizeLocale('en-US'), 'en');
  assert.equal(normalizeLocale('fr-FR'), 'zh-CN');
});

test('getMenuStrings and UI_COPY provide complete bilingual entries', () => {
  const zh = getMenuStrings('zh-CN');
  const en = getMenuStrings('en');
  assert.equal(zh.settings, '设置...');
  assert.equal(en.settings, 'Settings...');
  assert.equal(UI_COPY['zh-CN'].titleBar.quickOpen, '转到文件');
  assert.equal(UI_COPY.en.titleBar.quickOpen, 'Go to File');
});

test('StateStore persists locale preference across reloads', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'crystalmd-i18n-state-'));
  try {
    const store = new StateStore(tmpDir);
    const initial = await store.load();
    assert.equal(initial.locale, 'zh-CN');

    const updated = await store.update({ locale: 'en' });
    assert.equal(updated.locale, 'en');

    const reloaded = new StateStore(tmpDir);
    const loaded = await reloaded.load();
    assert.equal(loaded.locale, 'en');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
