import crypto from 'node:crypto';
import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { BrowserWindow } from 'electron';
import { z } from 'zod';
import type {
  McpRequestMessage,
  McpResponseMessage,
  McpServerStatus,
  McpToolName,
} from '../shared/types.js';

export const DEFAULT_MCP_PORT = 47821;
const MCP_REQUEST_TIMEOUT_MS = 10_000;
const MCP_MAX_BODY_BYTES = 1 * 1024 * 1024;

export interface CrystalMcpOptions {
  port?: number;
  enabled?: boolean;
  requireToken?: boolean;
  authToken?: string;
  authorizeOpenPath?: (filePath: string) => Promise<{ ok: boolean; error?: string; resolvedPath?: string }>;
  onStatusChange?: (status: McpServerStatus) => void;
}

export function sanitizeMcpPort(input: unknown, fallback = DEFAULT_MCP_PORT): number {
  const parsed = Number(input);
  if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) return parsed;
  return fallback;
}

export function isAllowedHostHeader(host: string | undefined): boolean {
  if (!host) return false;
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host.trim());
}

export function isAllowedOriginHeader(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1';
  } catch {
    return false;
  }
}

export function isCrossSiteFetchHeader(secFetchSite: string | string[] | undefined): boolean {
  if (!secFetchSite) return false;
  const val = Array.isArray(secFetchSite) ? secFetchSite[0] : secFetchSite;
  return typeof val === 'string' && val.toLowerCase() === 'cross-site';
}

export function verifyBearerToken(
  authHeader: string | undefined,
  expectedToken: string
): boolean {
  if (!expectedToken) return false;
  if (!authHeader || typeof authHeader !== 'string') return false;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return false;
  const provided = match[1].trim();
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(expectedToken, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MCP_MAX_BODY_BYTES) {
      throw new Error('Request payload too large (max 1 MB)');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return undefined;
  return JSON.parse(raw);
}

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class CrystalMcpServer {
  private server: http.Server | null = null;
  private pending = new Map<string, PendingCall>();
  private getWindow: () => BrowserWindow | null;
  private port: number;
  private enabled: boolean;
  private requireToken: boolean;
  private authToken: string;
  private authorizeOpenPath?: CrystalMcpOptions['authorizeOpenPath'];
  private onStatusChange?: CrystalMcpOptions['onStatusChange'];
  private status: McpServerStatus;

  constructor(getWindow: () => BrowserWindow | null, opts: CrystalMcpOptions = {}) {
    this.getWindow = getWindow;
    const envPort = process.env.CRYSTALMD_MCP_PORT;
    this.port = sanitizeMcpPort(envPort ?? opts.port, DEFAULT_MCP_PORT);
    this.enabled = Boolean(opts.enabled);
    this.requireToken = Boolean(opts.requireToken);
    this.authToken = opts.authToken || '';
    this.authorizeOpenPath = opts.authorizeOpenPath;
    this.onStatusChange = opts.onStatusChange;
    this.status = {
      enabled: this.enabled,
      running: false,
      port: this.port,
      url: null,
      requireToken: this.requireToken,
      error: null,
      requestCount: 0,
      lastToolName: null,
      lastRequestAt: null,
    };
  }

  getStatus(): McpServerStatus {
    return { ...this.status };
  }

  private setStatus(patch: Partial<McpServerStatus>): void {
    this.status = { ...this.status, ...patch };
    this.onStatusChange?.(this.getStatus());
  }

  handleRendererResponse(resp: McpResponseMessage): void {
    const entry = this.pending.get(resp.id);
    if (!entry) return;
    this.pending.delete(resp.id);
    clearTimeout(entry.timer);
    if (resp.ok) {
      entry.resolve(resp.data);
    } else {
      entry.reject(new Error(resp.error || 'Renderer MCP command failed'));
    }
  }

  private callRenderer(tool: McpToolName, args: Record<string, unknown>): Promise<unknown> {
    const win = this.getWindow();
    if (!win || win.isDestroyed()) {
      return Promise.reject(new Error('CrystalMD window is not open'));
    }

    this.setStatus({
      requestCount: this.status.requestCount + 1,
      lastToolName: tool,
      lastRequestAt: new Date().toISOString(),
    });

    const id = crypto.randomUUID();
    const message: McpRequestMessage = { id, tool, args };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CrystalMD editor command timed out (${tool})`));
      }, MCP_REQUEST_TIMEOUT_MS);

      this.pending.set(id, { resolve, reject, timer });
      try {
        win.webContents.send('mcp:request', message);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private createProtocolServer(): McpServer {
    const mcp = new McpServer({
      name: 'crystalmd',
      version: '1.0.11',
    });

    const formatToolResult = (data: unknown) => ({
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(data, null, 2),
        },
      ],
    });

    const formatToolError = (err: unknown) => ({
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: err instanceof Error ? err.message : String(err),
        },
      ],
    });

    mcp.tool(
      'get_editor_context',
      '获取当前 CrystalMD 编辑器现场状态：激活标签、视图模式、选中文本、光标位置、前后上下文、未保存状态、已打开标签列表及文档大纲标题。',
      {},
      async () => {
        try {
          const data = await this.callRenderer('get_editor_context', {});
          return formatToolResult(data);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    mcp.tool(
      'replace_selection',
      '原位替换用户在 CrystalMD 编辑器中当前选中的文本，并在编辑器中高亮显示修改处，同时弹出浮窗供用户确认保留或撤销。',
      {
        newMarkdown: z.string().describe('替换后的 Markdown 内容'),
        expectedSelection: z
          .string()
          .optional()
          .describe('可选：调用 get_editor_context 时看到的选中文本快照，防止用户在 Agent 思考期间改动选区导致误覆盖'),
        summary: z
          .string()
          .optional()
          .describe('可选：简短说明本次修改目的，显示在浮窗气泡中'),
      },
      async (args) => {
        try {
          const data = await this.callRenderer('replace_selection', args);
          return formatToolResult(data);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    mcp.tool(
      'insert_at_cursor',
      '在 CrystalMD 当前光标位置或文档末尾插入 Markdown 内容，并高亮显示新增内容、弹出确认/撤销浮窗。',
      {
        markdown: z.string().describe('要插入的 Markdown 内容'),
        position: z
          .enum(['cursor', 'end'])
          .optional()
          .describe('插入位置：cursor（当前光标，默认）或 end（文档末尾）'),
        summary: z
          .string()
          .optional()
          .describe('可选：简短说明本次插入目的，显示在浮窗气泡中'),
      },
      async (args) => {
        try {
          const data = await this.callRenderer('insert_at_cursor', args);
          return formatToolResult(data);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    mcp.tool(
      'open_and_focus',
      '在 CrystalMD 中打开（或切换到）已授权工作区或已打开目录内的指定 Markdown 文件，并可选跳转到某行或某个大纲标题。',
      {
        filePath: z.string().describe('要打开的 Markdown 文件绝对路径（需位于已授权工作区或已打开目录内）'),
        lineNumber: z.number().int().positive().optional().describe('可选：跳转到指定行号（1-based）'),
        headingIndex: z.number().int().nonnegative().optional().describe('可选：跳转到指定大纲标题索引（0-based）'),
      },
      async (args) => {
        try {
          if (this.authorizeOpenPath) {
            const auth = await this.authorizeOpenPath(args.filePath);
            if (!auth.ok) {
              return formatToolError(new Error(auth.error || '拒绝访问未授权路径'));
            }
            const nextArgs = auth.resolvedPath ? { ...args, filePath: auth.resolvedPath } : args;
            const data = await this.callRenderer('open_and_focus', nextArgs);
            return formatToolResult(data);
          }
          const data = await this.callRenderer('open_and_focus', args);
          return formatToolResult(data);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    mcp.tool(
      'editor_control',
      '执行轻量编辑器控制动作：撤销（undo）、重做（redo）、保存（save）或切换视图模式（set_mode）。',
      {
        action: z.enum(['undo', 'redo', 'save', 'set_mode']).describe('要执行的动作'),
        mode: z
          .enum(['wysiwyg', 'split', 'preview'])
          .optional()
          .describe('当 action 为 set_mode 时必填：目标视图模式'),
      },
      async (args) => {
        try {
          const data = await this.callRenderer('editor_control', args);
          return formatToolResult(data);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    return mcp;
  }

  async configure(opts: {
    enabled: boolean;
    port: number;
    requireToken: boolean;
    authToken?: string;
  }): Promise<McpServerStatus> {
    const nextPort = sanitizeMcpPort(opts.port, this.port);
    const needRestart = this.server !== null && (!opts.enabled || nextPort !== this.port);

    this.enabled = opts.enabled;
    this.port = nextPort;
    this.requireToken = opts.requireToken;
    if (opts.authToken !== undefined) {
      this.authToken = opts.authToken;
    }

    if (needRestart) {
      await this.stop();
    }

    if (this.enabled) {
      if (!this.server) {
        await this.start();
      } else {
        this.setStatus({
          enabled: true,
          port: this.port,
          requireToken: this.requireToken,
          url: `http://127.0.0.1:${this.port}/mcp`,
          error: null,
        });
      }
    } else {
      await this.stop();
      this.setStatus({
        enabled: false,
        running: false,
        port: this.port,
        requireToken: this.requireToken,
        url: null,
        error: null,
      });
    }

    return this.getStatus();
  }

  async start(): Promise<void> {
    if (!this.enabled || this.server) return;

    const httpServer = http.createServer(async (req, res) => {
      // Strictly block DNS rebinding, remote origins, and browser cross-site fetches
      if (
        !isAllowedHostHeader(req.headers.host) ||
        !isAllowedOriginHeader(req.headers.origin) ||
        isCrossSiteFetchHeader(req.headers['sec-fetch-site'])
      ) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Forbidden: local access only' }));
        return;
      }

      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);

      if (reqUrl.pathname === '/health' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            ok: true,
            app: 'CrystalMD',
            url: `http://127.0.0.1:${this.port}/mcp`,
            requireToken: this.requireToken,
          })
        );
        return;
      }

      if (reqUrl.pathname !== '/mcp') {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Not Found' }));
        return;
      }

      if (this.requireToken && !verifyBearerToken(req.headers.authorization, this.authToken)) {
        res.writeHead(401, {
          'Content-Type': 'application/json; charset=utf-8',
          'WWW-Authenticate': 'Bearer realm="CrystalMD MCP"',
        });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32001, message: 'Unauthorized: missing or invalid Bearer token' },
            id: null,
          })
        );
        return;
      }

      if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32000, message: 'Method not allowed (stateless MCP expects POST /mcp)' },
            id: null,
          })
        );
        return;
      }

      const mcp = this.createProtocolServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });

      res.on('close', () => {
        void transport.close();
        void mcp.close();
      });

      try {
        const body = await readJsonBody(req);
        await mcp.connect(transport);
        await transport.handleRequest(req, res, body);
      } catch (err) {
        if (!res.headersSent) {
          const msg = err instanceof Error ? err.message : 'Internal server error';
          const status = msg.includes('too large') ? 413 : 500;
          res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              error: { code: -32603, message: msg },
              id: null,
            })
          );
        }
      }
    });

    await new Promise<void>((resolve) => {
      httpServer.once('error', (err: NodeJS.ErrnoException) => {
        this.setStatus({
          enabled: this.enabled,
          running: false,
          port: this.port,
          requireToken: this.requireToken,
          url: null,
          error:
            err.code === 'EADDRINUSE'
              ? `端口 ${this.port} 已被占用，请在设置中更换其他端口`
              : err.message,
        });
        console.warn(`[CrystalMD MCP] Failed to listen on 127.0.0.1:${this.port}: ${err.message}`);
        resolve();
      });

      httpServer.listen(this.port, '127.0.0.1', () => {
        this.server = httpServer;
        this.setStatus({
          enabled: true,
          running: true,
          port: this.port,
          requireToken: this.requireToken,
          url: `http://127.0.0.1:${this.port}/mcp`,
          error: null,
        });
        console.log(`[CrystalMD MCP] Listening on http://127.0.0.1:${this.port}/mcp`);
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error('CrystalMD MCP server stopped'));
      this.pending.delete(id);
    }
    if (!this.server) return;
    const closing = this.server;
    this.server = null;
    await new Promise<void>((resolve) => {
      closing.close(() => resolve());
    });
    this.setStatus({
      running: false,
      url: null,
    });
  }
}
