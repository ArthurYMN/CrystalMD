import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  FileCode2,
  Keyboard,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { formatShortcut } from '../utils/shortcuts.js';
import { NativeModal } from './NativeModal.js';

export type HelpSectionId =
  | 'quickstart'
  | 'editing'
  | 'knowledge'
  | 'mcp'
  | 'security'
  | 'shortcuts';

interface HelpModalProps {
  open: boolean;
  initialSection?: HelpSectionId;
  isMac: boolean;
  mcpPort: number;
  mcpRunning: boolean;
  onClose: () => void;
  onOpenSettings: (tab: 'general' | 'mcp' | 'updates') => void;
}

interface HelpSectionMeta {
  id: HelpSectionId;
  title: string;
  icon: React.ReactNode;
  keywords: string;
}

export const HelpModal: React.FC<HelpModalProps> = ({
  open,
  initialSection = 'quickstart',
  isMac,
  mcpPort,
  mcpRunning,
  onClose,
  onOpenSettings,
}) => {
  const [section, setSection] = useState<HelpSectionId>(initialSection);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    setSection(initialSection);
    setQuery('');
  }, [open, initialSection]);

  const sections: HelpSectionMeta[] = useMemo(
    () => [
      {
        id: 'quickstart',
        title: '快速上手',
        icon: <Zap className="h-3.5 w-3.5" />,
        keywords: '开始 打开 文件夹 工作区 标签页 拖拽 外部修改 热重载',
      },
      {
        id: 'editing',
        title: '三模编辑与排版',
        icon: <FileCode2 className="h-3.5 w-3.5" />,
        keywords: 'wysiwyg split preview 所见即所得 分屏 源码 格式刷 表格 codemirror tiptap',
      },
      {
        id: 'knowledge',
        title: '知识库与导出',
        icon: <BookOpen className="h-3.5 w-3.5" />,
        keywords: '双链 wikilink 反向链接 图片 assets 去重 大纲 折叠 html pdf 导出',
      },
      {
        id: 'mcp',
        title: 'MCP 与 Agent 协同',
        icon: <Sparkles className="h-3.5 w-3.5" />,
        keywords: 'mcp codex antigravity agent 选区 高亮 确认 撤销 端口 token 47821',
      },
      {
        id: 'security',
        title: '安全与隐私边界',
        icon: <ShieldCheck className="h-3.5 w-3.5" />,
        keywords: '安全 隐私 本地 离线 127.0.0.1 origin token realpath 废纸篓 ed25519 更新',
      },
      {
        id: 'shortcuts',
        title: '快捷键速查',
        icon: <Keyboard className="h-3.5 w-3.5" />,
        keywords: '快捷键 shortcut 热键 cmd ctrl 搜索 切换 撤销 缩放 全屏',
      },
    ],
    []
  );

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sections;
    return sections.filter(
      (s) => s.title.toLowerCase().includes(q) || s.keywords.toLowerCase().includes(q)
    );
  }, [query, sections]);

  const shortcuts = useMemo(
    () => [
      ['新建笔记', formatShortcut(isMac, 'Mod+N')],
      ['打开文件', formatShortcut(isMac, 'Mod+O')],
      ['打开文件夹工作区', formatShortcut(isMac, 'Mod+Shift+O')],
      ['保存 / 另存为', `${formatShortcut(isMac, 'Mod+S')} / ${formatShortcut(isMac, 'Mod+Shift+S')}`],
      ['关闭当前标签页', formatShortcut(isMac, 'Mod+W')],
      ['转到文件 (Quick Open)', formatShortcut(isMac, 'Mod+P')],
      ['全文查找笔记', formatShortcut(isMac, 'Mod+K')],
      ['所见即所得 / 分屏 / 预览', `${formatShortcut(isMac, 'Mod+1')} / 2 / 3`],
      ['展开 / 收起目录树', formatShortcut(isMac, 'Mod+\\')],
      ['展开 / 收起文档大纲', formatShortcut(isMac, 'Mod+Shift+\\')],
      ['展开 / 收起关联面板', formatShortcut(isMac, 'Mod+Shift+I')],
      ['全屏专注模式', formatShortcut(isMac, 'Mod+Shift+F')],
      ['显示 / 隐藏源码行号', formatShortcut(isMac, 'Mod+Shift+L')],
      ['放大 / 缩小 / 重置缩放', `${formatShortcut(isMac, 'Mod+=')} / - / 0`],
      ['打开设置', formatShortcut(isMac, 'Mod+,')],
      ['打开本帮助手册', isMac ? '⇧⌘/ 或 F1' : 'F1'],
    ],
    [isMac]
  );

  return (
    <NativeModal
      open={open}
      onClose={onClose}
      title="CrystalMD 帮助手册（本地离线版）"
      maxWidthClass="max-w-3xl"
    >
      <div className="flex min-h-[440px] flex-col gap-4 text-xs sm:flex-row">
        {/* Left Navigation + Search */}
        <aside className="flex shrink-0 flex-col gap-2 border-b border-gray-200 pb-3 sm:w-48 sm:border-b-0 sm:border-r sm:pb-0 sm:pr-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选帮助章节..."
              className="w-full rounded-lg border border-gray-200 bg-gray-50 py-1.5 pl-8 pr-2.5 text-[11px] text-gray-900"
            />
          </div>

          <div className="flex flex-row gap-1 overflow-x-auto sm:flex-col">
            {filteredSections.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium whitespace-nowrap transition ${
                    active
                      ? 'bg-gray-900 text-white'
                      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                  }`}
                >
                  {item.icon}
                  {item.title}
                </button>
              );
            })}
            {filteredSections.length === 0 && (
              <div className="px-2 py-3 text-[11px] text-gray-400">未找到匹配章节</div>
            )}
          </div>
        </aside>

        {/* Right Content */}
        <div className="max-h-[68vh] min-w-0 flex-1 space-y-3 overflow-y-auto pr-1 leading-relaxed text-gray-700">
          {section === 'quickstart' && (
            <>
              <h3 className="text-sm font-bold text-gray-900">快速上手</h3>
              <p>
                CrystalMD 是一款纯本地跨平台 Markdown 编辑器与知识库工具，所有笔记均以标准 <code>.md</code> 文件直接保存在你的硬盘中，无云端锁定。
              </p>
              <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50 p-3">
                <div><strong>1. 打开单文件或工作区</strong>：直接双击 <code>.md</code> 文件打开，或拖入文件夹作为本地知识库工作区。</div>
                <div><strong>2. 多标签页并行编辑</strong>：支持中键快速关闭标签、未保存小圆点提示与自动保存。</div>
                <div><strong>3. 外部修改实时感知</strong>：若在终端或其他工具中改写了正在打开的文件，CrystalMD 会监听文件变更并提示刷新。</div>
                <div><strong>4. 一切配置集中在设置页</strong>：主题、默认模式、MCP 开关与自定义更新源均可通过 <code>{formatShortcut(isMac, 'Mod+,')}</code> 或右上角齿轮进入。</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings('general');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 font-medium text-gray-800 hover:bg-gray-100"
              >
                <Settings className="h-3.5 w-3.5" /> 打开通用设置
              </button>
            </>
          )}

          {section === 'editing' && (
            <>
              <h3 className="text-sm font-bold text-gray-900">三模编辑与排版</h3>
              <ul className="list-disc space-y-1.5 pl-4">
                <li><strong>所见即所得（WYSIWYG）</strong>：基于 Tiptap，适合沉浸写作与快速排版。</li>
                <li><strong>分屏实时源码（Split）</strong>：基于 CodeMirror 6，保留完整 Markdown 语法标识、行号槽、本地图片与 GFM 表格实时预览。</li>
                <li><strong>只读预览（Preview）</strong>：排版干净无干扰，适合审阅、分享或演讲；此模式下 MCP 仅读取选区，不允许直接改写。</li>
              </ul>
              <div className="space-y-1.5 rounded-xl border border-gray-200 bg-gray-50 p-3">
                <div className="font-semibold text-gray-900">效率神器</div>
                <div><strong>格式刷</strong>：单击进入单次格式复制，双击进入连续刷模式，按 <code>Esc</code> 退出。</div>
                <div><strong>可视化表格编辑</strong>：支持 8×8 网格插入、上下文操作条、边缘 <code>+</code> 追加行列、右键菜单及 <code>Tab</code> / <code>Shift+Tab</code> 跳格。</div>
                <div><strong>视图缩放</strong>：支持 50%–250% 缩放（触控板双指捏合或 <code>{formatShortcut(isMac, 'Mod+=')}</code> / <code>-</code> / <code>0</code>）。</div>
              </div>
            </>
          )}

          {section === 'knowledge' && (
            <>
              <h3 className="text-sm font-bold text-gray-900">知识库与导出</h3>
              <ul className="list-disc space-y-1.5 pl-4">
                <li><strong>双向链接</strong>：输入 <code>[[笔记名]]</code> 引用同工作区笔记；右侧关联面板自动展示正向链接与反向链接。</li>
                <li><strong>本地图片无缝存储</strong>：粘贴截图、拖入图片或点工具栏选图时，自动保存到当前笔记同级 <code>./assets/</code> 目录并按 SHA-256 去重，写入便携相对路径。</li>
                <li><strong>分层文档大纲</strong>：左侧支持 H1–H6 自动折叠与平滑定位。</li>
                <li><strong>快速跳转与全文检索</strong>：<code>{formatShortcut(isMac, 'Mod+P')}</code> 转到文件，<code>{formatShortcut(isMac, 'Mod+K')}</code> 全文检索。</li>
                <li><strong>高质量导出</strong>：通过「文件」菜单一键导出独立样式 HTML 或 A4 PDF。</li>
              </ul>
            </>
          )}

          {section === 'mcp' && (
            <>
              <h3 className="text-sm font-bold text-gray-900">MCP 与 Agent 协同（边看边改）</h3>
              <p>
                对于批量改文件，Agent 直接读写磁盘 <code>.md</code> 更快；但当你<strong>正看着 CrystalMD 窗口、选中一段话想让 Agent 现场润色/补全</strong>时，开启本地 MCP 服务能带来原生副驾体验。
              </p>

              <div className="space-y-1.5 rounded-xl border border-gray-200 bg-gray-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-gray-900">当前 MCP 状态</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                      mcpRunning ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'
                    }`}
                  >
                    {mcpRunning ? `运行中 · 端口 ${mcpPort}` : '已关闭（可在设置中开启）'}
                  </span>
                </div>
                <div><strong>第 1 步</strong>：进入「设置 → MCP 与 Agent」，打开开关并复制配置代码。</div>
                <div><strong>第 2 步</strong>：将配置粘贴进 Antigravity（<code>~/.gemini/config/mcp_config.json</code>）或 Codex（<code>~/.codex/config.toml</code>）。</div>
                <div><strong>第 3 步</strong>：在 CrystalMD 里选中文字 → 对 Agent 说出修改要求 → 编辑器会<strong>翡翠绿高亮修改处</strong>并弹出底部浮窗，点「确认」保留或「撤销」还原。</div>
              </div>

              <div className="space-y-1 rounded-xl border border-gray-200 bg-white p-3 text-[11px]">
                <div className="font-semibold text-gray-900">常见排查</div>
                <div>• <strong>连不上服务</strong>：先确认 CrystalMD 已启动且 MCP 开关处于开启状态；可用 <code>curl http://127.0.0.1:{mcpPort}/health</code> 测试。</div>
                <div>• <strong>端口冲突</strong>：若提示 <code>EADDRINUSE</code>，在设置中改成其他空闲端口（如 47822）并同步更新客户端配置。</div>
                <div>• <strong>Antigravity 报 401</strong>：Antigravity 原生 HTTP 配置不支持自定义 Header，接入时请关闭「启用 Bearer Token 鉴权」。</div>
                <div>• <strong>提示只读模式</strong>：当前处于 Preview 模式，请切换到 WYSIWYG 或 Split 模式后再让 Agent 修改。</div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings('mcp');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 font-medium text-white hover:bg-gray-800"
              >
                <Sparkles className="h-3.5 w-3.5" /> 前往 MCP 设置并复制接入指令
              </button>
            </>
          )}

          {section === 'security' && (
            <>
              <h3 className="text-sm font-bold text-gray-900">安全与隐私边界</h3>
              <ul className="list-disc space-y-1.5 pl-4">
                <li><strong>纯本地存储</strong>：CrystalMD 不上传你的任何笔记或图片；渲染 HTML 与导出均经 <code>DOMPurify</code> 安全过滤。</li>
                <li><strong>MCP 默认关闭</strong>：只有用户在设置中主动开启后，才会监听 <code>127.0.0.1</code> 本机回环地址。</li>
                <li><strong>防跨站与 DNS 重绑定</strong>：MCP 严格校验 <code>Host</code>、<code>Origin</code> 及 <code>Sec-Fetch-Site</code> 请求头，拒绝任何普通网页的本地探测请求。</li>
                <li><strong>路径越权拦截</strong>：<code>open_and_focus</code> 会通过 <code>fs.realpath</code> 解析真实路径，仅允许打开当前已授权工作区或已打开目录内的 Markdown 文件。</li>
                <li><strong>防误覆盖与可撤销</strong>：<code>replace_selection</code> 支持 <code>expectedSelection</code> 快照锁；所有 Agent 改动默认高亮并冒泡等待确认/撤销。</li>
                <li><strong>废纸篓保护</strong>：删除笔记或目录均调用系统废纸篓 / 回收站，避免误删不可恢复。</li>
                <li><strong>更新包数字验签</strong>：所有更新均校验 SHA-512 与 Ed25519 签名；私有部署可在「设置 → 更新与安全」中配置自定义更新源与公钥。</li>
              </ul>
            </>
          )}

          {section === 'shortcuts' && (
            <>
              <h3 className="text-sm font-bold text-gray-900">
                快捷键速查（{isMac ? 'macOS' : 'Windows / Linux'}）
              </h3>
              <div className="overflow-hidden rounded-xl border border-gray-200">
                <table className="w-full border-collapse text-[11px]">
                  <tbody>
                    {shortcuts.map(([label, keys], idx) => (
                      <tr
                        key={label}
                        className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50'}
                      >
                        <td className="border-b border-gray-100 px-3 py-2 text-gray-700">{label}</td>
                        <td className="border-b border-gray-100 px-3 py-2 text-right font-mono font-semibold text-gray-900">
                          {keys}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </NativeModal>
  );
};
