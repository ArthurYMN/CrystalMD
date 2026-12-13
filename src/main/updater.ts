import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { app, net, shell } from 'electron';
import type { StateStore } from './stateStore.js';
import type { UpdateAssetInfo, UpdateManifest, UpdateStatusState } from '../shared/types.js';
import {
  classifyServerChannel,
  compareSemver,
  computePublicKeyFingerprint,
  DEFAULT_LINGJING_UPDATE_PUBLIC_KEY_PEM,
  DEFAULT_LINGJING_UPDATE_SERVER_URLS,
  normalizeServerUrls,
  sanitizeUpdaterError,
  selectBestAssetForPlatform,
  verifySignedManifest,
} from './updaterCore.js';

export {
  classifyServerChannel,
  compareSemver,
  computePublicKeyFingerprint,
  DEFAULT_LINGJING_UPDATE_PUBLIC_KEY_PEM,
  DEFAULT_LINGJING_UPDATE_SERVER_URLS,
  normalizeServerUrls,
  sanitizeUpdaterError,
  selectBestAssetForPlatform,
  verifySignedManifest,
};

const execFileAsync = promisify(execFile);

interface LatestFeedResponse {
  app?: string;
  hasRelease?: boolean;
  manifest?: UpdateManifest;
  manifestJson?: string;
  signature?: string;
  keyFingerprint?: string;
}

export class CrystalUpdater {
  private stateStore: StateStore;
  private emitStatus: (state: UpdateStatusState) => void;
  private status: UpdateStatusState;
  private resolvedBaseUrl: string | null = null;
  private activeCheckPromise: Promise<UpdateStatusState> | null = null;
  private activeDownloadPromise: Promise<UpdateStatusState> | null = null;

  constructor(stateStore: StateStore, emitStatus: (state: UpdateStatusState) => void) {
    this.stateStore = stateStore;
    this.emitStatus = emitStatus;
    this.status = {
      status: 'idle',
      currentVersion: app.getVersion(),
      checkedAt: null,
      serverChannelLabel: null,
      manifest: null,
      selectedAsset: null,
      downloadProgress: null,
      downloadedFilePath: null,
      error: null,
      keyFingerprint: computePublicKeyFingerprint(this.resolvePublicKeyPem()),
      manual: false,
    };
  }

  getState(): UpdateStatusState {
    return { ...this.status };
  }

  private resolvePublicKeyPem(): string {
    const custom = this.stateStore.getPublicState().customUpdatePublicKey?.trim();
    return custom || DEFAULT_LINGJING_UPDATE_PUBLIC_KEY_PEM;
  }

  private resolveServerCandidates(): Array<{ url: string; isCustom: boolean }> {
    const custom = this.stateStore.getPublicState().customUpdateServerUrl?.trim();
    if (custom) {
      const normalized = normalizeServerUrls([custom]);
      if (normalized.length > 0) {
        return normalized.map((url) => ({ url, isCustom: true }));
      }
    }
    return DEFAULT_LINGJING_UPDATE_SERVER_URLS.map((url) => ({ url, isCustom: false }));
  }

  private updateState(patch: Partial<UpdateStatusState>): UpdateStatusState {
    this.status = {
      ...this.status,
      ...patch,
      currentVersion: app.getVersion(),
      keyFingerprint: computePublicKeyFingerprint(this.resolvePublicKeyPem()),
    };
    this.emitStatus({ ...this.status });
    return this.getState();
  }

  async checkForUpdates(opts?: { manual?: boolean }): Promise<UpdateStatusState> {
    const manual = Boolean(opts?.manual);
    if (this.activeCheckPromise) {
      return this.activeCheckPromise;
    }

    this.activeCheckPromise = (async () => {
      const candidates = this.resolveServerCandidates();
      const publicKeyPem = this.resolvePublicKeyPem();
      this.updateState({
        status: 'checking',
        error: null,
        manual,
      });

      let lastErrMsg = '暂时无法连接到更新服务器，请检查网络连接后重试';
      let matchedCandidate: { url: string; isCustom: boolean } | null = null;
      let feed: LatestFeedResponse | null = null;

      for (let i = 0; i < candidates.length; i++) {
        const candidate = candidates[i];
        const timeoutMs = i === 0 && candidates.length > 1 ? 3000 : 8000;
        try {
          const res = await net.fetch(`${candidate.url}/api/public/crystalmd/latest`, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (!res.ok) {
            lastErrMsg = `更新服务响应异常（HTTP ${res.status}），请稍后重试`;
            continue;
          }
          const json = (await res.json()) as LatestFeedResponse;
          matchedCandidate = candidate;
          feed = json;
          break;
        } catch {
          lastErrMsg = '暂时无法连接到更新服务器，请检查网络连接后重试';
        }
      }

      const checkedAt = new Date().toISOString();

      if (!matchedCandidate || !feed) {
        this.resolvedBaseUrl = null;
        return this.updateState({
          status: 'error',
          checkedAt,
          error: lastErrMsg,
        });
      }

      this.resolvedBaseUrl = matchedCandidate.url;
      const serverChannelLabel = classifyServerChannel(matchedCandidate.url, matchedCandidate.isCustom);

      if (!feed.hasRelease || !feed.manifestJson || !feed.signature) {
        return this.updateState({
          status: 'up-to-date',
          checkedAt,
          serverChannelLabel,
          manifest: null,
          selectedAsset: null,
          downloadedFilePath: null,
          downloadProgress: null,
          error: null,
        });
      }

      let manifest: UpdateManifest;
      try {
        manifest = verifySignedManifest(feed.manifestJson, feed.signature, publicKeyPem);
      } catch (err) {
        return this.updateState({
          status: 'error',
          checkedAt,
          serverChannelLabel,
          error: sanitizeUpdaterError(err),
        });
      }

      const currentVersion = app.getVersion();
      const cmp = compareSemver(manifest.version, currentVersion);
      if (cmp <= 0) {
        return this.updateState({
          status: 'up-to-date',
          checkedAt,
          serverChannelLabel,
          manifest,
          selectedAsset: null,
          downloadedFilePath: null,
          downloadProgress: null,
          error: null,
        });
      }

      const skippedVersion = this.stateStore.getPublicState().skippedUpdateVersion;
      if (!manual && !manifest.mandatory && skippedVersion === manifest.version) {
        return this.updateState({
          status: 'up-to-date',
          checkedAt,
          serverChannelLabel,
          manifest,
          selectedAsset: null,
          error: null,
        });
      }

      const selectedAsset: UpdateAssetInfo | null = selectBestAssetForPlatform(
        manifest.assets,
        process.platform,
        process.arch
      );

      // Check if we already downloaded and verified this exact asset
      let existingFilePath: string | null = null;
      if (selectedAsset) {
        const candidatePath = path.join(
          app.getPath('temp'),
          'crystalmd-updates',
          manifest.version,
          selectedAsset.filename
        );
        if (fs.existsSync(candidatePath)) {
          const valid = await this.verifyFileSha512(candidatePath, selectedAsset.sha512).catch(() => false);
          if (valid) {
            existingFilePath = candidatePath;
          }
        }
      }

      return this.updateState({
        status: existingFilePath ? 'downloaded' : 'available',
        checkedAt,
        serverChannelLabel,
        manifest,
        selectedAsset,
        downloadedFilePath: existingFilePath,
        downloadProgress: existingFilePath && selectedAsset
          ? {
              percent: 100,
              downloadedBytes: selectedAsset.sizeBytes,
              totalBytes: selectedAsset.sizeBytes,
              bytesPerSecond: 0,
            }
          : null,
        error: selectedAsset ? null : `当前系统平台（${process.platform}-${process.arch}）暂无可用安装包`,
      });
    })().finally(() => {
      this.activeCheckPromise = null;
    });

    return this.activeCheckPromise;
  }

  private async verifyFileSha512(filePath: string, expectedSha512: string): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha512');
      const rs = fs.createReadStream(filePath);
      rs.on('data', (chunk) => hash.update(chunk));
      rs.on('error', reject);
      rs.on('end', () => {
        resolve(hash.digest('hex').toLowerCase() === expectedSha512.trim().toLowerCase());
      });
    });
  }

  async downloadUpdate(): Promise<UpdateStatusState> {
    if (this.activeDownloadPromise) {
      return this.activeDownloadPromise;
    }

    const baseUrl = this.resolvedBaseUrl;
    const { manifest, selectedAsset } = this.status;
    if (!baseUrl || !manifest || !selectedAsset) {
      return this.updateState({
        status: 'error',
        error: '没有可下载的更新包，请先检查更新',
      });
    }

    this.activeDownloadPromise = (async () => {
      const destDir = path.join(app.getPath('temp'), 'crystalmd-updates', manifest.version);
      await fsp.mkdir(destDir, { recursive: true });
      const destPath = path.join(destDir, selectedAsset.filename);
      const partPath = `${destPath}.part`;

      this.updateState({
        status: 'downloading',
        error: null,
        downloadedFilePath: null,
        downloadProgress: {
          percent: 0,
          downloadedBytes: 0,
          totalBytes: selectedAsset.sizeBytes,
          bytesPerSecond: 0,
        },
      });

      let ws: fs.WriteStream | null = null;
      try {
        const downloadUrl = `${baseUrl}${selectedAsset.downloadPath}`;
        const res = await net.fetch(downloadUrl, { method: 'GET' });
        if (!res.ok || !res.body) {
          throw new Error(`下载安装包失败 (HTTP ${res.status})`);
        }

        const headerLen = Number(res.headers.get('content-length') || 0);
        const totalBytes = headerLen > 0 ? headerLen : selectedAsset.sizeBytes;

        const hash = crypto.createHash('sha512');
        ws = fs.createWriteStream(partPath);
        const reader = res.body.getReader();

        let downloadedBytes = 0;
        const startedAt = Date.now();
        let lastEmitAt = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;

          const buf = Buffer.from(value);
          hash.update(buf);
          downloadedBytes += buf.byteLength;

          if (!ws.write(buf)) {
            await new Promise<void>((resolve) => ws!.once('drain', resolve));
          }

          const now = Date.now();
          if (now - lastEmitAt >= 150) {
            lastEmitAt = now;
            const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
            const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
            this.updateState({
              downloadProgress: {
                percent,
                downloadedBytes,
                totalBytes,
                bytesPerSecond: Math.round(downloadedBytes / elapsedSec),
              },
            });
          }
        }

        await new Promise<void>((resolve, reject) => {
          ws!.end((err?: Error | null) => (err ? reject(err) : resolve()));
        });
        ws = null;

        const actualSha512 = hash.digest('hex').toLowerCase();
        if (actualSha512 !== selectedAsset.sha512.trim().toLowerCase()) {
          await fsp.unlink(partPath).catch(() => {});
          throw new Error('安装包 SHA-512 完整性校验失败，文件可能已损坏或被篡改');
        }

        await fsp.rename(partPath, destPath);
        return this.updateState({
          status: 'downloaded',
          downloadedFilePath: destPath,
          downloadProgress: {
            percent: 100,
            downloadedBytes,
            totalBytes: totalBytes || downloadedBytes,
            bytesPerSecond: 0,
          },
          error: null,
        });
      } catch (err) {
        if (ws) {
          ws.destroy();
        }
        await fsp.unlink(partPath).catch(() => {});
        return this.updateState({
          status: 'error',
          error: sanitizeUpdaterError(err, '下载更新失败，请稍后重试'),
        });
      }
    })().finally(() => {
      this.activeDownloadPromise = null;
    });

    return this.activeDownloadPromise;
  }

  async installDownloadedUpdate(): Promise<{ ok: boolean; mode: 'relaunch' | 'opened-installer'; message: string }> {
    const filePath = this.status.downloadedFilePath;
    const asset = this.status.selectedAsset;
    if (!filePath || !asset || !fs.existsSync(filePath)) {
      throw new Error('找不到已下载的更新安装包，请重新下载');
    }

    const okSha = await this.verifyFileSha512(filePath, asset.sha512);
    if (!okSha) {
      await fsp.unlink(filePath).catch(() => {});
      this.updateState({ status: 'available', downloadedFilePath: null, error: '安装包校验失败，请重新下载' });
      throw new Error('安装包校验失败，请重新下载');
    }

    this.updateState({ status: 'installing', error: null });

    try {
      if (process.platform === 'darwin') {
        if (asset.packageType === 'zip' || filePath.toLowerCase().endsWith('.zip')) {
          const extractDir = path.join(path.dirname(filePath), 'extracted');
          await fsp.rm(extractDir, { recursive: true, force: true });
          await fsp.mkdir(extractDir, { recursive: true });
          await execFileAsync('ditto', ['-xk', filePath, extractDir]);

          const entries = await fsp.readdir(extractDir, { withFileTypes: true });
          const appEntry = entries.find((e) => e.isDirectory() && e.name.endsWith('.app'));
          if (!appEntry) {
            throw new Error('更新包中未找到 CrystalMD.app');
          }
          const extractedAppPath = path.join(extractDir, appEntry.name);
          await execFileAsync('xattr', ['-cr', extractedAppPath]).catch(() => {});

          const appMarkerIdx = process.execPath.indexOf('.app/Contents/');
          const currentAppPath = appMarkerIdx > 0 ? process.execPath.slice(0, appMarkerIdx + 4) : null;
          let canReplaceInPlace = false;
          if (app.isPackaged && currentAppPath && !currentAppPath.startsWith('/Volumes/')) {
            try {
              await fsp.access(path.dirname(currentAppPath), fs.constants.W_OK);
              canReplaceInPlace = true;
            } catch {
              canReplaceInPlace = false;
            }
          }

          if (canReplaceInPlace && currentAppPath) {
            const scriptPath = path.join(path.dirname(filePath), 'apply-update.sh');
            const backupPath = `${currentAppPath}.bak-${Date.now()}`;
            const script = [
              '#!/bin/sh',
              `PID=${process.pid}`,
              'i=0',
              'while kill -0 "$PID" 2>/dev/null; do',
              '  i=$((i + 1))',
              '  if [ "$i" -ge 150 ]; then break; fi',
              '  sleep 0.2',
              'done',
              `TARGET="${currentAppPath.replace(/"/g, '\\"')}"`,
              `SOURCE="${extractedAppPath.replace(/"/g, '\\"')}"`,
              `BACKUP="${backupPath.replace(/"/g, '\\"')}"`,
              'if [ -e "$TARGET" ]; then mv "$TARGET" "$BACKUP"; fi',
              'if mv "$SOURCE" "$TARGET"; then',
              '  xattr -cr "$TARGET" 2>/dev/null || true',
              '  rm -rf "$BACKUP"',
              '  open -n "$TARGET"',
              'else',
              '  if [ -e "$BACKUP" ] && [ ! -e "$TARGET" ]; then mv "$BACKUP" "$TARGET"; fi',
              'fi',
              '',
            ].join('\n');
            await fsp.writeFile(scriptPath, script, { mode: 0o755 });
            const child = spawn('/bin/sh', [scriptPath], {
              detached: true,
              stdio: 'ignore',
            });
            child.unref();
            setTimeout(() => app.quit(), 250);
            return {
              ok: true,
              mode: 'relaunch',
              message: '正在替换应用并自动重启至新版本...',
            };
          }

          shell.showItemInFolder(extractedAppPath);
          this.updateState({ status: 'downloaded' });
          return {
            ok: true,
            mode: 'opened-installer',
            message: '已解压新版 CrystalMD.app 并清除隔离属性，请在打开的访达窗口中拖入「应用程序」完成替换。',
          };
        }

        const openErr = await shell.openPath(filePath);
        if (openErr) throw new Error(openErr);
        this.updateState({ status: 'downloaded' });
        return {
          ok: true,
          mode: 'opened-installer',
          message: '已打开新版磁盘镜像 (.dmg)，请拖入「应用程序」完成更新。',
        };
      }

      if (process.platform === 'win32') {
        const child = spawn(filePath, [], { detached: true, stdio: 'ignore' });
        child.unref();
        setTimeout(() => app.quit(), 300);
        return {
          ok: true,
          mode: 'relaunch',
          message: '已启动新版安装程序，应用即将退出以完成安装...',
        };
      }

      // Linux AppImage / package
      await fsp.chmod(filePath, 0o755).catch(() => {});
      const runningAppImage = process.env.APPIMAGE;
      if (runningAppImage && asset.packageType === 'appimage') {
        try {
          await fsp.access(path.dirname(runningAppImage), fs.constants.W_OK);
          const scriptPath = path.join(path.dirname(filePath), 'apply-update-linux.sh');
          const script = [
            '#!/bin/sh',
            `PID=${process.pid}`,
            'i=0',
            'while kill -0 "$PID" 2>/dev/null; do',
            '  i=$((i + 1))',
            '  if [ "$i" -ge 150 ]; then break; fi',
            '  sleep 0.2',
            'done',
            `cp -f "${filePath.replace(/"/g, '\\"')}" "${runningAppImage.replace(/"/g, '\\"')}"`,
            `chmod +x "${runningAppImage.replace(/"/g, '\\"')}"`,
            `"${runningAppImage.replace(/"/g, '\\"')}" >/dev/null 2>&1 &`,
            '',
          ].join('\n');
          await fsp.writeFile(scriptPath, script, { mode: 0o755 });
          const child = spawn('/bin/sh', [scriptPath], { detached: true, stdio: 'ignore' });
          child.unref();
          setTimeout(() => app.quit(), 250);
          return {
            ok: true,
            mode: 'relaunch',
            message: '正在替换 AppImage 并自动重启...',
          };
        } catch {
          // fall back to showing in folder
        }
      }

      shell.showItemInFolder(filePath);
      this.updateState({ status: 'downloaded' });
      return {
        ok: true,
        mode: 'opened-installer',
        message: '已打开安装包所在目录，请手动运行完成更新。',
      };
    } catch (err) {
      this.updateState({
        status: 'error',
        error: (err as Error).message || '安装更新失败',
      });
      throw err;
    }
  }
}
