import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { StateStore } from '../src/main/stateStore.js';
import {
  createFolder,
  createNote,
  findBacklinks,
  movePath,
  readDocument,
  renamePath,
  saveImageAsset,
  scanWorkspaceTree,
  searchWorkspace,
  writeDocument,
} from '../src/main/workspace.js';

test('workspace CRUD, scanning, assets dedup, search, and backlinks', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'crystalmd-test-'));
  try {
    // 1. Create folder & notes
    const folderA = await createFolder(tmpRoot, '项目文档');
    const emptyFolder = await createFolder(tmpRoot, '空目录测试');
    const note1 = await createNote(folderA.path, '架构设计');
    const note2 = await createNote(tmpRoot, '首页索引');

    // 2. Write content with links
    await writeDocument(note2.path, '# 首页索引\n\n请查看 [[架构设计|系统架构]] 或 [链接](项目文档/架构设计.md)\n');
    const readBack = await readDocument(note2.path);
    assert.match(readBack.content, /系统架构/);

    // 3. Save image to ./assets/ and verify SHA-256 deduplication
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
    const img1 = await saveImageAsset(note1.path, 'screenshot.png', 'image/png', pngBytes);
    assert.equal(img1.relativePath, './assets/screenshot.png');
    assert.equal(img1.deduplicated, false);

    const img2 = await saveImageAsset(note1.path, 'copy.png', 'image/png', pngBytes);
    assert.equal(img2.relativePath, './assets/screenshot.png');
    assert.equal(img2.deduplicated, true);

    // 4. Scan tree: empty user folder visible, image-only ./assets/ folder hidden
    const tree = await scanWorkspaceTree(tmpRoot);
    const folderNames = tree.folders.map((f) => f.name);
    assert.ok(folderNames.includes('项目文档'));
    assert.ok(folderNames.includes('空目录测试'));
    assert.ok(!folderNames.includes('assets'));
    assert.equal(tree.docs.length, 2);

    // 5. Search & backlinks
    const searchHits = await searchWorkspace(tmpRoot, '系统架构');
    assert.equal(searchHits.length, 1);
    assert.equal(searchHits[0].path, note2.path);

    const backlinks = await findBacklinks(tmpRoot, note1.path);
    assert.equal(backlinks.length, 1);
    assert.equal(backlinks[0].sourcePath, note2.path);

    // 6. Rename & move + cycle protection
    const renamed = await renamePath(note1.path, '新架构设计');
    assert.equal(path.basename(renamed.newPath), '新架构设计.md');

    await assert.rejects(movePath(folderA.path, folderA.path), /自身或其子文件夹/);
    const moved = await movePath(renamed.newPath, emptyFolder.path);
    assert.equal(path.dirname(moved.newPath), emptyFolder.path);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('StateStore removes individual and clears recent workspaces and files', async () => {
  const tmpData = await fs.mkdtemp(path.join(os.tmpdir(), 'crystalmd-state-'));
  const wsA = path.join(tmpData, 'wsA');
  const wsB = path.join(tmpData, 'wsB');
  const file1 = path.join(wsA, 'a.md');
  const file2 = path.join(wsB, 'b.md');
  try {
    await fs.mkdir(wsA, { recursive: true });
    await fs.mkdir(wsB, { recursive: true });
    await fs.writeFile(file1, '# A', 'utf-8');
    await fs.writeFile(file2, '# B', 'utf-8');

    const store = new StateStore(tmpData);
    const initial = await store.load();
    assert.equal(initial.showLineNumbers, true);
    assert.equal(initial.autoCheckUpdates, true);
    assert.equal(initial.customUpdateServerUrl, '');

    const updatedServer = await store.update({
      customUpdateServerUrl: 'https://lingjing.example.com/',
      autoCheckUpdates: false,
    });
    assert.equal(updatedServer.customUpdateServerUrl, 'https://lingjing.example.com');
    assert.equal(updatedServer.autoCheckUpdates, false);

    const hiddenLineNumbers = await store.update({ showLineNumbers: false });
    assert.equal(hiddenLineNumbers.showLineNumbers, false);
    const reloadedStore = new StateStore(tmpData);
    const reloaded = await reloadedStore.load();
    assert.equal(reloaded.showLineNumbers, false);
    const restoredLineNumbers = await reloadedStore.update({ showLineNumbers: true });
    assert.equal(restoredLineNumbers.showLineNumbers, true);

    await store.recordRecentWorkspace(wsA);
    await store.recordRecentWorkspace(wsB);
    await store.recordRecentFile(file1);
    await store.recordRecentFile(file2);

    const afterRemoveWs = await store.removeRecentWorkspace(wsB);
    assert.deepEqual(afterRemoveWs.recentWorkspaces, [wsA]);
    assert.equal(afterRemoveWs.lastWorkspacePath, null);

    const afterRemoveFile = await store.removeRecentFile(file1);
    assert.deepEqual(afterRemoveFile.recentFiles, [file2]);

    const afterClear = await store.clearRecentWorkspaces();
    assert.deepEqual(afterClear.recentWorkspaces, []);
    const afterClearFiles = await store.clearRecentFiles();
    assert.deepEqual(afterClearFiles.recentFiles, []);
  } finally {
    await fs.rm(tmpData, { recursive: true, force: true });
  }
});
