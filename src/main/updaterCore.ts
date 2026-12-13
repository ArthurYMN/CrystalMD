import crypto from 'node:crypto';
import type { UpdateAssetInfo, UpdateManifest } from '../shared/types.js';

export const DEFAULT_LINGJING_UPDATE_SERVER_URLS = [
  'http://192.168.1.58:8089',
  'http://112.26.202.82:9089',
];

export const DEFAULT_LINGJING_UPDATE_PUBLIC_KEY_PEM = [
  '-----BEGIN PUBLIC KEY-----',
  'MCowBQYDK2VwAyEAfIZkBcbgbXfLXXXbvkYvt845U0KZeXyHj/dvSojrviM=',
  '-----END PUBLIC KEY-----',
  '',
].join('\n');

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export function compareSemver(a: string, b: string): number {
  const ma = SEMVER_RE.exec(a.trim());
  const mb = SEMVER_RE.exec(b.trim());
  if (!ma || !mb) {
    return a.localeCompare(b, undefined, { numeric: true });
  }
  for (let i = 1; i <= 3; i++) {
    const na = Number(ma[i]);
    const nb = Number(mb[i]);
    if (na !== nb) return na > nb ? 1 : -1;
  }
  const pa = ma[4] || '';
  const pb = mb[4] || '';
  if (!pa && !pb) return 0;
  if (!pa) return 1;
  if (!pb) return -1;

  const segA = pa.split('.');
  const segB = pb.split('.');
  const len = Math.max(segA.length, segB.length);
  for (let i = 0; i < len; i++) {
    const sa = segA[i];
    const sb = segB[i];
    if (sa === undefined) return -1;
    if (sb === undefined) return 1;
    const isNumA = /^\d+$/.test(sa);
    const isNumB = /^\d+$/.test(sb);
    if (isNumA && isNumB) {
      const n1 = Number(sa);
      const n2 = Number(sb);
      if (n1 !== n2) return n1 > n2 ? 1 : -1;
    } else if (isNumA !== isNumB) {
      return isNumA ? -1 : 1;
    } else if (sa !== sb) {
      return sa > sb ? 1 : -1;
    }
  }
  return 0;
}

export function normalizeServerUrls(urls: string[]): string[] {
  const out: string[] = [];
  for (const raw of urls) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        if (!out.includes(trimmed)) out.push(trimmed);
      }
    } catch {
      // ignore invalid URL
    }
  }
  return out;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  if (host.startsWith('192.168.') || host.startsWith('10.')) return true;
  const m = /^172\.(\d{1,3})\./.exec(host);
  if (m) {
    const oct = Number(m[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

export function classifyServerChannel(url: string, isCustom: boolean): string {
  if (isCustom) return '自定义更新源';
  try {
    const parsed = new URL(url);
    return isPrivateOrLocalHostname(parsed.hostname)
      ? '官方更新服务（内网通道）'
      : '官方更新服务（公网通道）';
  } catch {
    return '官方更新服务';
  }
}

export function sanitizeUpdaterError(
  err: unknown,
  fallback = '暂时无法连接到更新服务器，请检查网络连接后重试'
): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const scrubbed = trimmed
    .replace(/https?:\/\/[^\s)）]+/gi, '[更新服务器]')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '[服务器节点]');
  return scrubbed;
}

export function computePublicKeyFingerprint(publicKeyPem: string): string {
  const trimmed = publicKeyPem.trim();
  if (!trimmed) return '';
  return crypto
    .createHash('sha256')
    .update(`${trimmed}\n`)
    .digest('hex')
    .slice(0, 16);
}

export function verifySignedManifest(
  manifestJson: string,
  signatureBase64: string,
  publicKeyPem: string
): UpdateManifest {
  if (!manifestJson || !signatureBase64) {
    throw new Error('服务器返回的更新清单缺少签名数据');
  }
  let keyObj: crypto.KeyObject;
  try {
    keyObj = crypto.createPublicKey(publicKeyPem.trim());
  } catch (err) {
    throw new Error(`签名公钥格式无效：${(err as Error).message}`);
  }

  let verified = false;
  try {
    verified = crypto.verify(
      null,
      Buffer.from(manifestJson, 'utf-8'),
      keyObj,
      Buffer.from(signatureBase64, 'base64')
    );
  } catch {
    verified = false;
  }
  if (!verified) {
    throw new Error('更新清单 Ed25519 数字签名校验失败，已拒绝应用此更新');
  }

  const parsed = JSON.parse(manifestJson) as Partial<UpdateManifest>;
  if (!parsed || typeof parsed.version !== 'string' || !parsed.version.trim() || !Array.isArray(parsed.assets)) {
    throw new Error('更新清单结构无效');
  }
  return parsed as UpdateManifest;
}

export function selectBestAssetForPlatform(
  assets: UpdateAssetInfo[],
  platform: NodeJS.Platform,
  arch: string
): UpdateAssetInfo | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;

  const normArch = arch === 'arm64' ? 'arm64' : 'x64';
  const targetPlatform =
    platform === 'darwin'
      ? `darwin-${normArch}`
      : platform === 'win32'
        ? `win32-${normArch}`
        : `linux-${normArch}`;

  const typePriority: Record<string, number> =
    platform === 'darwin'
      ? { zip: 100, dmg: 70 }
      : platform === 'win32'
        ? { exe: 100, zip: 70 }
        : { appimage: 100, deb: 80, zip: 60, other: 40 };

  const scoreAsset = (a: UpdateAssetInfo): number => {
    const typeScore = typePriority[a.packageType.toLowerCase()] ?? 10;
    if (a.platform === targetPlatform) return 1000 + typeScore;
    if (platform === 'darwin' && normArch === 'arm64' && a.platform === 'darwin-x64') {
      return 500 + typeScore;
    }
    if (platform === 'win32' && normArch === 'arm64' && a.platform === 'win32-x64') {
      return 500 + typeScore;
    }
    if (platform === 'linux' && normArch === 'arm64' && a.platform === 'linux-x64') {
      return 500 + typeScore;
    }
    return -1;
  };

  let best: UpdateAssetInfo | null = null;
  let bestScore = -1;
  for (const asset of assets) {
    const s = scoreAsset(asset);
    if (s > bestScore) {
      bestScore = s;
      best = asset;
    }
  }
  return best;
}
