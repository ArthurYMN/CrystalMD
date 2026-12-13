# CrystalMD

**CrystalMD** 是从「灵晶知枢 (Lingjing Nexus)」知识库编辑器模块完整抽离打造的跨平台本地 Markdown 桌面编辑器（Electron + React 19 + TypeScript + Tailwind CSS v4 + Tiptap），支持 macOS / Windows / Linux。

## 核心能力

- **三模无缝切换**：所见即所得（WYSIWYG）、分屏源码（Split）、只读阅读预览（Preview），底层共用统一排版样式与 `DOMPurify` 安全过滤。
- **本地工作区统一管理**：打开任意本地文件夹作为工作区，支持多级嵌套目录树、实时文件监听（外部修改提示）、拖拽移动目录、内联重命名、快速过滤、全文搜索（`Cmd/Ctrl + K`）、双向链接（`[[笔记名]]` / 反向链接）以及移入系统废纸篓。
- **单文件快速打开与系统关联**：支持从访达（Finder）/ 资源管理器直接双击 `.md` / `.markdown` 打开，支持多标签页并行编辑、拖入文件或文件夹自动挂载，也可一键“作为工作区打开目录”。
- **本地图片无缝存储**：粘贴截图、拖拽图片或工具栏选图时，自动保存到当前笔记同级 `./assets/` 目录（带 SHA-256 去重）并写入便携相对路径 `![alt](./assets/...)`。
- **文档大纲与导出**：左侧可折叠分级文档大纲（支持 H1–H6 一键折叠与平滑定位），支持导出独立样式 HTML 与 PDF，支持浅色 / 深色 / 跟随系统三种外观。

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
npm run dist -- --win
npm run dist -- --linux
```

## macOS 设为 `.md` 文件默认打开方式

1. 将打包生成的 `release/mac-arm64/CrystalMD.app`（或从 `.dmg` 拖入）安装到 `/Applications/CrystalMD.app`。
2. 在访达（Finder）中右键任意 `.md` 文件 → **显示简介（Get Info）**。
3. 在 **打开方式（Open with）** 下拉框中选择 **CrystalMD**，点击 **全部更改（Change All...）** 即可。

## 分发给其他 Mac 用户（无付费 Apple 开发者证书）

由于构建包仅做本地 ad-hoc 签名而未经过 Apple 公证（Notarization），通过微信或浏览器下载到其他 Mac 时，macOS 会打上 `com.apple.quarantine` 隔离标记并提示「“CrystalMD”已损坏，无法打开」。让对方将应用拖入「应用程序」后在终端执行一行命令解除隔离即可正常打开（`.dmg` 内亦附带了《首次安装说明.txt》）：

```bash
xattr -cr /Applications/CrystalMD.app
```
