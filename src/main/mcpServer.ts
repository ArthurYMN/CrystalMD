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

function resolveConfiguredPort(): number {
  const raw = process.env.CRYSTALMD_MCP_PORT;
  if (!raw) return DEFAULT_MCP_PORT;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) return parsed;
  return DEFAULT_MCP_PORT;
}

function isAllowedHostHeader(host: string | undefined): boolean {
  if (!host) return true;
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host.trim());
}

function isAllowedOriginHeader(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1';
  } catch {
    return false;
  }
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  const maxBytes = 4 * 1024 * 1024;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Request payload too large');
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
  private status: McpServerStatus;

  constructor(getWindow: () => BrowserWindow | null, port = resolveConfiguredPort()) {
    this.getWindow = getWindow;
    this.port = port;
    this.status = {
      enabled: true,
      running: false,
      port,
      url: null,
      error: null,
    };
  }

  getStatus(): McpServerStatus {
    return { ...this.status };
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
      version: '1.0.9',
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
      '在 CrystalMD 中打开（或切换到）指定路径的 Markdown 文件，并可选跳转到某行或某个大纲标题。',
      {
        filePath: z.string().describe('要打开的 Markdown 文件绝对路径'),
        lineNumber: z.number().int().positive().optional().describe('可选：跳转到指定行号（1-based）'),
        headingIndex: z.number().int().nonnegative().optional().describe('可选：跳转到指定大纲标题索引（0-based）'),
      },
      async (args) => {
        try {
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

  async start(): Promise<void> {
    if (this.server) return;

    const httpServer = http.createServer(async (req, res) => {
      if (!isAllowedHostHeader(req.headers.host) || !isAllowedOriginHeader(req.headers.origin)) {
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
          })
        );
        return;
      }

      if (reqUrl.pathname !== '/mcp') {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Not Found' }));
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
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              error: {
                code: -32603,
                message: err instanceof Error ? err.message : 'Internal server error',
              },
              id: null,
            })
          );
        }
      }
    });

    await new Promise<void>((resolve) => {
      httpServer.once('error', (err: NodeJS.ErrnoException) => {
        this.status = {
          enabled: true,
          running: false,
          port: this.port,
          url: null,
          error: err.message,
        };
        console.warn(`[CrystalMD MCP] Failed to listen on 127.0.0.1:${this.port}: ${err.message}`);
        resolve();
      });

      httpServer.listen(this.port, '127.0.0.1', () => {
        this.server = httpServer;
        this.status = {
          enabled: true,
          running: true,
          port: this.port,
          url: `http://127.0.0.1:${this.port}/mcp`,
          error: null,
        };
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
    this.status = {
      ...this.status,
      running: false,
      url: null,
    };
  }
}
