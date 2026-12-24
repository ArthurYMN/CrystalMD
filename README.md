<p align="center">
  <img src="./src/renderer/public/logo.svg" alt="CrystalMD Logo" width="76" height="76" />
</p>

<h1 align="center">CrystalMD</h1>

<p align="center">
  <strong>纯本地、跨平台、支持 AI Agent 现场协同的现代 Markdown 桌面编辑器</strong>
</p>

<p align="center">
  <a href="https://crystalmd.arthurymn.com/"><strong>官方网站</strong></a> · <a href="./README.md"><strong>简体中文</strong></a> · <a href="./README.en.md">English</a> · <a href="https://github.com/ArthurYMN/CrystalMD/releases/latest">下载最新版</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-10b981.svg" alt="MIT License" />
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-3b82f6.svg" alt="Platforms" />
  <img src="https://img.shields.io/badge/MCP-Streamable%20HTTP-6366f1.svg" alt="MCP Ready" />
  <img src="https://img.shields.io/badge/i18n-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%2F%20English-18181b.svg" alt="Bilingual" />
</p>

---

<p align="center">
  <img src="./docs/images/hero-mcp-copilot.png" alt="CrystalMD 主界面与 MCP Agent 现场高亮确认浮窗" width="100%" />
</p>

> **纯本地优先的跨平台开源 Markdown 桌面编辑器**，基于 **MIT 协议** 发布。所有笔记始终以标准 `.md` 与便携 `./assets/` 目录保存在本地硬盘，零云端绑定。

---

## 核心亮点

### 1. MCP × Agent 现场协同（边看边改，高亮冒泡确认）
CrystalMD 内置轻量 **Streamable HTTP MCP Server**（默认关闭，可在设置页一键开启），专为 **“你在窗口里选中一段文字，让 Codex / Antigravity 原位润色改写”** 场景打造：
- **仅暴露 5 个现场态原语**：`get_editor_context`、`replace_selection`、`insert_at_cursor`、`open_and_focus`、`editor_control`，绝不重复包装 Agent 自己更擅长的磁盘读写。
- **双引擎高亮不污染文档**：WYSIWYG（Tiptap）与 Split（CodeMirror 6）均通过装饰器以翡翠绿高亮修改处，不破坏文档内容与撤销栈。
- **底部浮窗确认 / 撤销**：每次改写均弹出浮窗（含修改摘要与 `±字数`），点击 **确认** 清除高亮保留修改，点击 **撤销** 恢复原文与选区。
- **防误覆盖快照锁**：`replace_selection` 支持 `expectedSelection` 校验，避免 Agent 思考期间用户切换选区导致误覆盖。

<p align="center">
  <img src="./docs/images/feature-settings-mcp.png" alt="CrystalMD 统一设置中心 - MCP 与 Agent 一键接入配置" width="100%" />
</p>

### 2. 三模无缝切换与可视化表格编辑
- **WYSIWYG 所见即所得**（Tiptap）：沉浸写作、实时富文本排版。
- **Split 分屏实时源码**（CodeMirror 6）：保留全部 Markdown 语法标识、精准行号槽、本地图片与 GFM 表格实时预览，支持 **格式刷**（单击单次 / 双击连续，`Esc` 退出）。
- **Preview 只读预览**：干净清爽的阅读视图（MCP 在此模式仅读取选区，禁止改写）。
- **可视化表格编辑**：8×8 网格插入、sticky 上下文操作条、边缘 `+` 追加行列、右键分组菜单、`Tab` / `Shift+Tab` 跳格与列对齐序列化。

<p align="center">
  <img src="./docs/images/feature-split-tables.png" alt="CrystalMD 深色模式分屏实时源码与可视化 GFM 表格编辑" width="100%" />
</p>

### 3. 统一设置中心、中英双语与离线帮助手册
- **简体中文 / English 双语即时切换**：设置中切换后，原生菜单栏、标题栏、欢迎页、设置中心、帮助手册与更新弹窗立即同步刷新，无需重启。
- **所有配置集中管理**：通用偏好、外观主题（跟随系统 / 浅色 / 深色）、MCP 开关/端口/Token 与一键复制接入指令、自定义更新源与 Ed25519 公钥全部收口到 **设置（`Cmd/Ctrl + ,`）**。
- **内置本地离线帮助手册**：点击右上角书本图标（`⇧⌘/` 或 `F1`）即可按关键词检索快速上手、三模编辑、MCP 接入排查、安全边界与快捷键速查表。

<p align="center">
  <img src="./docs/images/feature-help-i18n.png" alt="CrystalMD 内置本地离线帮助手册与双语界面" width="100%" />
</p>

### 4. 本地知识库与高质量导出
- **文件夹工作区**：多级嵌套目录树、实时文件监听、拖拽移动、内联重命名、移入系统废纸篓可恢复。
- **极速导航**：`Cmd/Ctrl + P` Quick Open 模糊跳转（支持 `:行号`、`@标题`、`?关键词`）、`Cmd/Ctrl + K` 工作区全文检索。
- **双向链接**：支持 `[[笔记名]]`，右侧面板实时呈现正向链接与反向链接。
- **本地图片无缝存储**：粘贴截图、拖拽或选图自动落盘 `./assets/` 并按 SHA-256 去重。
- **导出 HTML / PDF**：导出独立样式 HTML 网页或 A4 PDF 文档，支持 50%–250% 平滑缩放。

---

## 快速接入 MCP（Codex / Antigravity）

1. 打开 CrystalMD → **设置（`Cmd/Ctrl + ,`）→ MCP 与 Agent** → 打开 **本地 MCP 控制接口** 开关（默认端点 `http://127.0.0.1:47821/mcp`）。
2. 将配置复制到对应 Agent 客户端（设置页支持一键复制）：

**Antigravity**（`~/.gemini/config/mcp_config.json`）：
```json
{
  "mcpServers": {
    "crystalmd": {
      "url": "http://127.0.0.1:47821/mcp"
    }
  }
}
```
> 注：Antigravity 原生 HTTP 配置暂不支持自定义 Header，接入时请保持「启用 Bearer Token 鉴权」关闭（仍受 `127.0.0.1` 回环与 Host/Origin 校验保护）。

**OpenAI Codex**（`~/.codex/config.toml` 或 CLI）：
```toml
[mcp_servers.crystalmd]
url = "http://127.0.0.1:47821/mcp"
```
```bash
codex mcp add crystalmd --url http://127.0.0.1:47821/mcp
```

**健康检查**：
```bash
curl http://127.0.0.1:47821/health
```

---

## 安全与边界红线

- **默认关闭、用户可控**：新装默认关闭 MCP，开启后随时可在设置页一键关停。
- **严格回环与防跨站**：仅监听 `127.0.0.1`，校验 `Host` / `Origin` 及 `Sec-Fetch-Site: cross-site`，阻断 DNS 重绑定与网页探测。
- **工作区目录隔离**：`open_and_focus` 强制通过 `fs.realpath` 校验真实路径与 Markdown 扩展名，防止越权访问或符号链接逃逸。
- **负载与鉴权保护**：单次请求上限 `1 MB`；可选 Bearer Token 采用 `crypto.timingSafeEqual` 恒定时间比较，`/health` 永不泄露 Token。
- **渲染与更新安全**：HTML 渲染与导出均经 `DOMPurify` 过滤；应用更新强制校验 SHA-512 与 Ed25519 数字签名。

---

## 开发与跨平台打包

```bash
# 安装依赖
npm install

# 本地启动开发模式
npm run dev

# 类型检查与单元测试
npm run typecheck
npm test

# 构建生产包
npm run build

# 打包 macOS (.app / .dmg / .zip)
npm run dist:mac

# 打包 Windows (NSIS) / Linux (AppImage)
npm run dist:win
npm run dist -- --linux
```

## macOS 安装提示

由于本地构建包默认采用 ad-hoc 签名（未经过 Apple 公证），通过浏览器下载到其他 Mac 首次打开若提示「已损坏，无法打开」，将应用拖入「应用程序」后执行一行命令解除隔离即可：

```bash
xattr -cr /Applications/CrystalMD.app
```

## 开源协议

本项目基于 [MIT License](./LICENSE) 协议开源 © 2026 Arthur。欢迎提交 Issue 与 Pull Request！
