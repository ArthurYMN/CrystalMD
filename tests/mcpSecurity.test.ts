import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_MCP_PORT,
  isAllowedHostHeader,
  isAllowedOriginHeader,
  isCrossSiteFetchHeader,
  sanitizeMcpPort,
  verifyBearerToken,
} from '../src/main/mcpServer.js';
import { StateStore } from '../src/main/stateStore.js';

test('sanitizeMcpPort validates unprivileged TCP port range', () => {
  assert.equal(sanitizeMcpPort(47821), 47821);
  assert.equal(sanitizeMcpPort('48000'), 48000);
  assert.equal(sanitizeMcpPort(80, DEFAULT_MCP_PORT), DEFAULT_MCP_PORT);
  assert.equal(sanitizeMcpPort(70000, DEFAULT_MCP_PORT), DEFAULT_MCP_PORT);
  assert.equal(sanitizeMcpPort('abc', DEFAULT_MCP_PORT), DEFAULT_MCP_PORT);
  assert.equal(sanitizeMcpPort(47821.5, DEFAULT_MCP_PORT), DEFAULT_MCP_PORT);
});

test('isAllowedHostHeader allows loopback hosts and blocks missing or external hosts', () => {
  assert.equal(isAllowedHostHeader('127.0.0.1:47821'), true);
  assert.equal(isAllowedHostHeader('localhost:47821'), true);
  assert.equal(isAllowedHostHeader('[::1]:47821'), true);
  assert.equal(isAllowedHostHeader('127.0.0.1'), true);
  assert.equal(isAllowedHostHeader(undefined), false);
  assert.equal(isAllowedHostHeader(''), false);
  assert.equal(isAllowedHostHeader('evil.com:47821'), false);
  assert.equal(isAllowedHostHeader('127.0.0.1.evil.com'), false);
});

test('isAllowedOriginHeader and isCrossSiteFetchHeader block browser CSRF', () => {
  assert.equal(isAllowedOriginHeader(undefined), true);
  assert.equal(isAllowedOriginHeader('http://127.0.0.1:5173'), true);
  assert.equal(isAllowedOriginHeader('http://localhost:3000'), true);
  assert.equal(isAllowedOriginHeader('https://evil.example'), false);
  assert.equal(isAllowedOriginHeader('not-a-url'), false);

  assert.equal(isCrossSiteFetchHeader(undefined), false);
  assert.equal(isCrossSiteFetchHeader('same-origin'), false);
  assert.equal(isCrossSiteFetchHeader('cross-site'), true);
  assert.equal(isCrossSiteFetchHeader(['cross-site']), true);
});

test('verifyBearerToken enforces exact Bearer token matching', () => {
  const token = 'secret-token-value-123456';
  assert.equal(verifyBearerToken(`Bearer ${token}`, token), true);
  assert.equal(verifyBearerToken(`bearer ${token}`, token), true);
  assert.equal(verifyBearerToken(`Bearer wrong-token-value-123`, token), false);
  assert.equal(verifyBearerToken(`Bearer short`, token), false);
  assert.equal(verifyBearerToken(token, token), false);
  assert.equal(verifyBearerToken(undefined, token), false);
  assert.equal(verifyBearerToken(`Bearer ${token}`, ''), false);
});

test('StateStore defaults MCP to disabled with generated token and persists changes', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'crystalmd-mcp-state-'));
  try {
    const store = new StateStore(tmpDir);
    const initial = await store.load();
    assert.equal(initial.mcpEnabled, false);
    assert.equal(initial.mcpPort, DEFAULT_MCP_PORT);
    assert.equal(initial.mcpRequireToken, false);
    assert.ok(initial.mcpAuthToken.length >= 16);

    const updated = await store.update({
      mcpEnabled: true,
      mcpPort: 48888,
      mcpRequireToken: true,
      customUpdateServerUrl: 'https://updates.example.com/',
    });
    assert.equal(updated.mcpEnabled, true);
    assert.equal(updated.mcpPort, 48888);
    assert.equal(updated.mcpRequireToken, true);
    assert.equal(updated.customUpdateServerUrl, 'https://updates.example.com');

    const reloaded = new StateStore(tmpDir);
    const loaded = await reloaded.load();
    assert.equal(loaded.mcpEnabled, true);
    assert.equal(loaded.mcpPort, 48888);
    assert.equal(loaded.mcpRequireToken, true);
    assert.equal(loaded.mcpAuthToken, initial.mcpAuthToken);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
