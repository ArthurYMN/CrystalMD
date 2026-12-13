import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import type { UpdateAssetInfo } from '../src/shared/types.js';
import {
  classifyServerChannel,
  compareSemver,
  computePublicKeyFingerprint,
  DEFAULT_LINGJING_UPDATE_PUBLIC_KEY_PEM,
  normalizeServerUrls,
  sanitizeUpdaterError,
  selectBestAssetForPlatform,
  verifySignedManifest,
} from '../src/main/updaterCore.js';

test('compareSemver compares major, minor, patch, v-prefix, and prerelease tags accurately', () => {
  assert.equal(compareSemver('1.0.3', '1.0.2'), 1);
  assert.equal(compareSemver('v1.0.3', '1.0.3'), 0);
  assert.equal(compareSemver('1.0.2', '1.0.3'), -1);
  assert.equal(compareSemver('1.1.0', '1.0.99'), 1);
  assert.equal(compareSemver('1.0.3', '1.0.3-beta.1'), 1);
  assert.equal(compareSemver('1.0.3-beta.2', '1.0.3-beta.1'), 1);
});

test('normalizeServerUrls trims slashes, filters invalid protocols, and deduplicates', () => {
  const res = normalizeServerUrls([
    '  http://192.168.1.58:8089///  ',
    'ftp://bad.example.com',
    'not-a-url',
    'https://lingjing.example.com/',
    'http://192.168.1.58:8089',
  ]);
  assert.deepEqual(res, ['http://192.168.1.58:8089', 'https://lingjing.example.com']);
});

test('verifySignedManifest verifies Ed25519 signature and rejects tampered payloads or wrong keys', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const manifestObj = {
    app: 'crystalmd',
    version: '1.0.3',
    channel: 'stable',
    releaseNotes: 'Auto update test',
    mandatory: false,
    minSupportedVersion: '1.0.0',
    publishedAt: '2026-12-13T00:00:00.000Z',
    assets: [],
  };
  const manifestJson = JSON.stringify(manifestObj);
  const sig = crypto
    .sign(null, Buffer.from(manifestJson, 'utf-8'), crypto.createPrivateKey(privateKey))
    .toString('base64');

  const verified = verifySignedManifest(manifestJson, sig, publicKey);
  assert.equal(verified.version, '1.0.3');

  const tamperedJson = JSON.stringify({ ...manifestObj, version: '9.9.9' });
  assert.throws(() => verifySignedManifest(tamperedJson, sig, publicKey), /签名校验失败/);

  const otherPair = crypto.generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  assert.throws(() => verifySignedManifest(manifestJson, sig, otherPair.publicKey), /签名校验失败/);

  // Verify embedded Lingjing production key parses cleanly and matches expected fingerprint
  assert.equal(computePublicKeyFingerprint(DEFAULT_LINGJING_UPDATE_PUBLIC_KEY_PEM), 'cbae1f8476c0406c');
});

test('selectBestAssetForPlatform prefers zip on macOS, exe on Windows, and appimage on Linux', () => {
  const assets: UpdateAssetInfo[] = [
    {
      id: 'a-dmg',
      platform: 'darwin-arm64',
      packageType: 'dmg',
      filename: 'CrystalMD-1.0.3-arm64.dmg',
      sizeBytes: 100,
      sha512: 'abc',
      downloadPath: '/api/public/crystalmd/download/a-dmg',
    },
    {
      id: 'a-zip',
      platform: 'darwin-arm64',
      packageType: 'zip',
      filename: 'CrystalMD-1.0.3-arm64-mac.zip',
      sizeBytes: 90,
      sha512: 'def',
      downloadPath: '/api/public/crystalmd/download/a-zip',
    },
    {
      id: 'a-win',
      platform: 'win32-x64',
      packageType: 'exe',
      filename: 'CrystalMD-Setup-1.0.3.exe',
      sizeBytes: 110,
      sha512: 'ghi',
      downloadPath: '/api/public/crystalmd/download/a-win',
    },
    {
      id: 'a-lin',
      platform: 'linux-x64',
      packageType: 'appimage',
      filename: 'CrystalMD-1.0.3.AppImage',
      sizeBytes: 120,
      sha512: 'jkl',
      downloadPath: '/api/public/crystalmd/download/a-lin',
    },
  ];

  assert.equal(selectBestAssetForPlatform(assets, 'darwin', 'arm64')?.id, 'a-zip');
  assert.equal(selectBestAssetForPlatform(assets, 'darwin', 'x64'), null);
  assert.equal(selectBestAssetForPlatform(assets, 'win32', 'x64')?.id, 'a-win');
  assert.equal(selectBestAssetForPlatform(assets, 'linux', 'x64')?.id, 'a-lin');

  // Rosetta fallback: arm64 Mac can fall back to x64 zip when no arm64 asset is published
  const x64Only: UpdateAssetInfo[] = [
    { ...assets[1], id: 'a-zip-x64', platform: 'darwin-x64' },
  ];
  assert.equal(selectBestAssetForPlatform(x64Only, 'darwin', 'arm64')?.id, 'a-zip-x64');
});

test('classifyServerChannel & sanitizeUpdaterError never expose server IPs or URLs', () => {
  assert.equal(classifyServerChannel('http://192.168.1.58:8089', false), '官方更新服务（内网通道）');
  assert.equal(classifyServerChannel('http://112.26.202.82:9089', false), '官方更新服务（公网通道）');
  assert.equal(classifyServerChannel('https://mirror.example.com', true), '自定义更新源');

  const scrubbed = sanitizeUpdaterError(
    new Error('connect ECONNREFUSED 192.168.1.58:8089 via http://112.26.202.82:9089/api/public')
  );
  assert.equal(scrubbed.includes('192.168.1.58'), false);
  assert.equal(scrubbed.includes('112.26.202.82'), false);
  assert.equal(scrubbed.includes('http://'), false);
});
