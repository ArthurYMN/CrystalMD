# CrystalMD 相对 LingjingNexus 编辑器的功能新增与优化清单

> **比对基准**：`LingjingNexus/web/src/components/KnowledgeEditor.tsx`、`LingjingNexus/web/src/components/WikiFolderTree.tsx`、`LingjingNexus/web/src/index.css`（LingjingNexus 原版） vs. CrystalMD 当前实现。
>
> **说明**：LingjingNexus 原版已具备三模切换（分屏 / 所见即所得 / 预览）、分层可折叠大纲、全屏专注、自动增高源码框（`field-sizing: content`）、双链与图床、Yjs 实时协同、权限与版本历史。以下仅列举 **CrystalMD 迁出之后新增或显著优化的能力**，供后续直接交给 AI 照此对 LingjingNexus 编辑器执行回流优化。

---

## 一、核心编辑体验升级（强烈建议回流到 LingjingNexus）

### 1. 编辑器内容等比缩放系统（Zoom）
- **参考源码**：
  - `CrystalMD/src/renderer/src/utils/zoom.ts`
  - `CrystalMD/src/renderer/src/components/MarkdownEditor.tsx`（L318–L387）
  - `CrystalMD/src/renderer/src/index.css`（L118–L331）
- **解决痛点**：原版编辑区和预览区字号固定，高分屏阅读或演示场景无法调节阅读尺度。
- **实现要点**：
  - 缩放范围 `50%–250%`，默认 `100%`，预设档位 `[50, 75, 85, 90, 100, 110, 125, 150, 175, 200, 250]`，按钮步进对齐 `10%`。
  - **4 种交互方式**：工具栏右侧控件（缩小 / 下拉百分比 / 放大 / 非 100% 时显示重置按钮）、快捷键 `Mod+=` / `Mod+-` / `Mod+0`、**编辑区容器内 `Ctrl/Cmd + 滚轮`**（自动区分普通鼠标滚轮 10% 步进 vs. 触控板双指捏合平滑缩放 `delta = -deltaY * 0.65`，并动态把当前非预设百分比插入下拉选项）。
  - **纯 CSS 变量等比排版**：在外层注入 `--crystal-zoom: zoom / 100`，`.ProseMirror`、`.markdown-preview`、`.lj-md-split-pane` 和行号栏均基于 `calc(base * var(--crystal-zoom, 1))`，内部 `h1–h6` / `p` / `li` / `code` / `pre` / `blockquote` / `table` 全部改为 `em` 相对单位，避免 `transform: scale()` 导致文字发虚或滚动容器错位。
  - 状态防抖（300ms）持久化（Web 端存 `localStorage`）。

### 2. 双模式同步行号栏（Line Numbers Gutter）
- **参考源码**：
  - `CrystalMD/src/renderer/src/components/MarkdownEditor.tsx`（L108–L137、L1100–L1251）
  - `CrystalMD/src/renderer/src/index.css`（L744–L878）
- **解决痛点**：长文档编写、校对及配合行号跳转时缺乏行位置参考。
- **实现要点**：
  - 工具栏右侧增加「行号」切换按钮 + 快捷键 `Mod+Shift+L`，开关状态持久化。
  - **分屏源码模式（Split）**：在自动增高 `<textarea>` 左侧挂载等宽行号槽（`.lj-editor-gutter`），并通过不可见镜像层（`.lj-md-mirror`）+ `ResizeObserver` 逐行测量软换行（soft-wrap）后的真实渲染高度，解决长文本折行时行号漂移问题。
  - **所见即所得模式（WYSIWYG）**：遍历 `.ProseMirror` 块级节点（`collectWysiwygBlocks`：处理 `H1–H6`、`P`、`LI` 嵌套列表、`PRE`、`HR`、`TABLE`、`BLOCKQUOTE`），通过 `getBoundingClientRect()` 测量每个块的顶部位置和首行行高渲染块行号，随内容编辑、窗口缩放、Zoom 比例实时重算。
  - **交互联动**：当前光标所在行/块的行号高亮（`.lj-editor-gutter-active`）；点击任意行号可直接定位光标到该行首或该块（WYSIWYG 通过 `editor.view.posAtDOM` 定位）。行号栏宽度随总行数位数自动伸缩。

### 3. 分屏源码模式专业输入增强 + 独立撤销/重做栈
- **参考源码**：
  - `CrystalMD/src/renderer/src/utils/undoHistory.ts`
  - `CrystalMD/src/renderer/src/components/MarkdownEditor.tsx`（L395–L454、L716–L935）
- **解决痛点**：原版 Split 模式的 `<textarea>` 是 React 受控组件，一旦通过工具栏或代码插入 Markdown 语法就会清空浏览器原生 Undo 栈；同时缺少 Tab 缩进与列表回车续写。
- **实现要点**：
  - **自定义撤销栈 `SplitUndoManager`**：最多保留 150 步；连续普通输入在 400ms 且字符变动 ≤ 4 内自动合并（coalesce）；工具栏格式化、快捷键、Tab 缩进、回车续写等操作强制独立成步（`forceNewEntry = true`）；每次撤销/重做完整恢复 `selectionStart` / `selectionEnd` 光标选区。
  - **工具栏补齐 Undo / Redo 按钮**：带可用态禁用状态与快捷键提示；Split 模式接管 `Mod+Z`、`Mod+Shift+Z`、`Ctrl+Y`（Win/Linux）；WYSIWYG 模式调用编辑器自身的撤销/重做命令。
  - **`Tab` / `Shift+Tab` 缩进**：在源码框内支持 2 空格缩进与行首反缩进。
  - **回车自动续写（Auto-continue on Enter）**：在 `- [ ] `（待办）、`- ` / `* `（无序列表）、`1. `（有序列表，自动递增序号）、`> `（引用块）行尾按回车自动续写下一项；若当前列表/引用项内容为空，再按一次回车自动清除前缀退出列表。

### 4. 双模式统一的 Markdown 排版快捷键系统（含 macOS Option 死键兼容）
- **参考源码**：
  - `CrystalMD/src/renderer/src/utils/shortcuts.ts`
  - `CrystalMD/src/renderer/src/components/MarkdownEditor.tsx`（L218–L240、L489–L505、L936–L987）
- **解决痛点**：原版仅有 `Cmd/Ctrl+S` 保存快捷键及 Tiptap 内置基础键，分屏源码模式几乎无排版快捷键，且 macOS 下 `Cmd+Option+键` 会因产生死键字符导致 `e.key` 匹配失败。
- **实现要点**：
  - 新增 `matchMarkdownShortcut`，优先用物理键位 `e.code` 判定，彻底修复 macOS `Option` 组合键（如 `⌘⌥1`、`⌘⌥C`、`⌘⌥T`）产出 `¡`/`ç`/`†` 时失效的问题。
  - 新增 `formatShortcut(isMac, combo)`，自动输出 macOS 符号（`⌘⇧X`、`⌘⌥1`）或 Win/Linux 标签（`Ctrl+Shift+X`）。
  - WYSIWYG（通过自定义 Tiptap Extension）与 Split 模式完全对齐以下快捷键：
    - **行内格式**：`Mod+B` 加粗、`Mod+I` 斜体、`Mod+Shift+X` 删除线、`Mod+Shift+H` 高亮、`Mod+E` 行内代码
    - **标题与段落**：`Mod+Alt+0` 正文、`Mod+Alt+1..6` H1–H6
    - **列表与块级**：`Mod+Shift+8` 无序列表、`Mod+Shift+7` 有序列表、`Mod+Shift+9` 待办列表、`Mod+Shift+B` 引用块、`Mod+Alt+C` 代码块、`Mod+Alt+T` 插入 3×3 表格、`Mod+Alt+H` 分割线、`Mod+Alt+I` 触发图片上传
    - **视图与面板**：`Mod+1/2/3` 三模切换、`Mod+\` 目录树折叠、`Mod+Shift+\` 文档大纲折叠、`Mod+Shift+I` 右侧关联面板折叠、`Mod+Shift+F` 全屏专注、`Mod+Shift+L` 行号开关

### 5. VS Code 风格快速跳转面板（Quick Open：`Mod+P`）
- **参考源码**：
  - `CrystalMD/src/renderer/src/utils/fuzzyMatch.ts`
  - `CrystalMD/src/renderer/src/components/QuickOpenModal.tsx`
  - `CrystalMD/src/renderer/src/components/MarkdownEditor.tsx`（L1253–L1330）
- **解决痛点**：文档数量增多后，靠目录树逐层点击或全局全文搜索切文档、跳长文标题/行号不够快。
- **实现要点**：
  - **词边界感知 DP 模糊匹配（`fuzzyMatch`）**：支持空格分词多 token、连续字符奖励、路径分隔符与驼峰词首边界奖励、命中字符高亮（`<mark className="lj-quick-open-mark">`），结合当前文档/最近访问权重排序。
  - **4 种快捷前缀模式**：
    - 默认输入：模糊搜文档标题与路径（支持 `关键词:42` 打开文档后直接跳至第 42 行）
    - `:行号`：跳转到当前文档指定行（同时支持 Split 精准定位光标与滚屏、WYSIWYG 滚动+高亮目标块+定位光标、Preview 按比例滚动）
    - `@标题`：模糊搜索当前文档所有 H1–H6 标题并直接跳转（显示 `H1..H6` 徽标与行号 `Lxx`）
    - `?关键词`：一键平滑切换至全文搜索弹窗并自动带入检索词
  - 基于原生 `<dialog>` 实现，支持 `↑/↓` 与 `Ctrl+N/P` 列表循环导航、`Enter` 确认、`Esc` 与点击外部关闭（含 `closedby="any"` 兼容兜底）。

### 6. 实时字数/词数/行数统计与文档信息补全
- **参考源码**：
  - `CrystalMD/src/renderer/src/utils/markdown.ts`（L333–L340）
  - `CrystalMD/src/renderer/src/components/MarkdownEditor.tsx`（L1667–L1669）
- **实现要点**：提供 `countMarkdownStats`（准确区分中文汉字与英文/数字词数、去空白字符数、总行数），在编辑器顶部面包屑右侧实时展示 `X 词 · Y 字`，并在右侧属性面板展示词数/字符/行数。

---

## 二、工作区布局、侧栏交互与 UI/UX 打磨（建议同步到 LingjingNexus）

### 7. Portal 顶层悬浮提示组件（`FloatingTooltip`）
- **参考源码**：
  - `CrystalMD/src/renderer/src/components/FloatingTooltip.tsx`
  - `CrystalMD/src/renderer/src/index.css`（L1072–L1102）
- **解决痛点**：原版工具栏使用浏览器原生 `title`（延迟高、样式不可控、不能展示快捷键徽标），侧栏折叠按钮的 CSS Tooltip 在 `overflow: hidden` 容器内存在边缘裁剪风险。
- **实现要点**：使用 `createPortal(..., document.body)` 渲染在 `fixed z-[9999]`；`useLayoutEffect` 自动做视口边缘碰撞翻转（`top ↔ bottom`、`left ↔ right`）与坐标夹紧；原生支持主文案 + `<kbd>` 快捷键胶囊；在窗口滚动、缩放、按 `Esc` 或点击按钮时立即隐藏，杜绝残留。全工具栏与侧栏控件统一接入。

### 8. 三栏自由拖拽调宽（`ResizeHandle`）+ 右侧信息栏可折叠
- **参考源码**：
  - `CrystalMD/src/renderer/src/components/ResizeHandle.tsx`
  - `CrystalMD/src/renderer/src/App.tsx`（L119–L169）
  - `CrystalMD/src/renderer/src/components/MarkdownEditor.tsx`（L2341–L2437）
- **解决痛点**：原版知识目录（`lg:w-60`）、大纲（`lg:w-52`）、右侧关联/版本栏（`lg:w-64`）均为固定宽度，且右侧栏无法收起，窄屏或分屏源码模式下编辑区偏挤。
- **实现要点**：
  - 目录树（180–420px）、文档大纲（168–380px）、右侧信息栏（200–400px）之间插入拖拽分隔手柄 `ResizeHandle`，拖拽宽度持久化至 `localStorage`。
  - 拖拽期间挂 `.lj-wiki-panel-resizing`（禁用 `transition`），消除 CSS 过渡导致的跟手延迟。
  - 右侧关联与版本信息栏支持一键折叠/展开（`Mod+Shift+I`），释放主写作区宽度。

### 9. 双左侧栏收拢合并为单一紧凑 Dock + 一键全收/全展
- **参考源码**：
  - `CrystalMD/src/renderer/src/App.tsx`（L178–L210、L1124–L1252）
  - `CrystalMD/src/renderer/src/components/PanelToggleIconButton.tsx`
  - `CrystalMD/src/renderer/src/index.css`（L942–L1070）
- **解决痛点**：原版把「知识目录」和「文档大纲」同时收起后，左侧会并排留出两条 44px 窄条，浪费横向空间。
- **实现要点**：
  - 目录树与大纲顶部均新增「一键收起目录与大纲」按钮（`ChevronsLeft`）。
  - 两者同时收起时，大纲平滑收拢（`.lj-outline-tucking` 320ms）后与目录合并为**单列 44px 竖向 Dock**，内含「展开目录 / 展开大纲 / 同时展开两者（`ChevronsRight`）」三个按钮；从 Dock 展开时附带弹簧入场动画（`crystal-panel-from-dock`）与按钮脉冲反馈（`initialPulse`），兼容 `prefers-reduced-motion`。
  - 折叠按钮配色从原版 amber/blue 统一收敛为中性灰 Quiet Tech 风格（`lj-panel-toggle-neutral`），弱化工具区抢眼度。

### 10. 目录树即时过滤 + 单篇快捷导出 + 排版/暗黑细节修补
- **目录树即时过滤**：`CrystalMD/src/renderer/src/components/LocalFolderTree.tsx`（L517–L536）在目录树顶部增加即时搜索过滤框（按标题/路径过滤，输入时自动展开目录，带一键清空），弥补原版 `WikiFolderTree` 无内置过滤的短板。
- **单篇快捷导出 HTML / PDF**：`CrystalMD/src/renderer/src/utils/markdown.ts`（L342–L405）提供 `buildExportHtmlDocument`（生成自带完整样式、适配亮/暗主题的独立单文件 HTML）；Web 端可直接下载 `.html`，或结合打印样式调用 `window.print()` 导出 PDF。
- **细节与暗黑模式修补**：
  - 补齐 `.ProseMirror p.is-editor-empty:first-child::before` 占位符样式；
  - 标题大纲跳转补 `scroll-margin-top: 4rem`，避免被 sticky 工具栏遮挡；
  - 完整补齐暗黑模式下行号槽、Quick Open 高亮/徽标、Portal Tooltip、`input/select/textarea` 及双链标签的对比度适配；
  - 统一抽取 `PanelToggleIconButton` 等独立组件，降低超大单文件（原版 `KnowledgeEditor.tsx` 达 4500+ 行）的维护复杂度。

---

## 三、桌面端独立化专属功能（仅作参考，Lingjing Web 端按需取舍）

以下能力是 CrystalMD 作为本地 Electron 客户端独有的，**迁移回 LingjingNexus 时无需照搬**（仅多标签页可按产品规划决定是否引入）：
- **多文件标签页栏（Multi-Tab）**：`CrystalMD/src/renderer/src/components/TitleBar.tsx`（L140–L202）支持同时打开多篇文档标签页、中键关闭、未保存状态圆点提示、切换/关闭自动保存。（*若 Lingjing 希望支持知识库内多文档并行对照编辑，可借鉴此交互*）
- **本地工作区与文件系统集成**：`CrystalMD/src/main/workspace.ts`、`CrystalMD/src/main/index.ts`、`CrystalMD/src/main/stateStore.ts`（Chokidar 文件监听与外部冲突提示、同级 `./assets/` 图片 SHA-256 去重与 `crystal-asset://` 协议、Finder 双击关联与拖入打开、系统废纸篓、窗口状态持久化、原生菜单栏）。
- **欢迎页与最近记录管理**：`CrystalMD/src/renderer/src/components/WelcomeView.tsx`（晶体轨道微动效、鼠标跟随高光卡片、最近文件夹/文件支持单条移除与一键清空）。
- **单元测试覆盖**：`CrystalMD/tests/` 下补充了 `zoom.test.ts`、`shortcuts.test.ts`、`undoHistory.test.ts`、`fuzzyMatch.test.ts`、`markdown.test.ts`、`workspace.test.ts` 六组 `node:test` 自动化单测，可把前 4 组纯工具单测直接同步带入 Lingjing。

---

## 四、回流 LingjingNexus 时的关键架构适配与避坑提示（给后续 AI 的指令要点）

当后续让 AI 依据本说明改造 `LingjingNexus/web/src/components/KnowledgeEditor.tsx` 时，务必提醒它注意以下 5 点：

1. **Yjs 实时协同下的 Undo / Redo 适配**：Lingjing 的 WYSIWYG 模式启用了 `Collaboration` 且关闭了 `StarterKit` 内置 history（`StarterKit.configure({ history: false })`）。接入工具栏撤销/重做按钮时，WYSIWYG 侧需确认调用的是协作扩展提供的 `editor.commands.undo()` / `editor.commands.redo()`（`yUndoPlugin`），**严禁重新打开 `StarterKit` 的本地 history**；Split 源码模式则直接引入 `SplitUndoManager` 即可。
2. **保留 Lingjing 的双链与权限体系**：CrystalMD 使用文件名/路径双链（`data-wiki-target` / `#crystal-wiki-`），Lingjing 使用文档 ID 双链（`data-wiki-doc-id` / `#wiki-doc-`）且存在只读权限（`!detail.canEdit`）。接入快捷键、行号点击、Quick Open 跳转及外链处理时，必须沿用 Lingjing 的 `doc.id` 跳转与 `detail.canEdit` 只读守卫。
3. **Web 浏览器快捷键冲突处理**：
   - `Cmd/Ctrl + P` 默认触发浏览器打印，可在知识库页面内 `e.preventDefault()` 拦截为 Quick Open（与 VS Code Web / Notion 一致），同时保留 `Cmd/Ctrl + K` 全局搜索；
   - `Ctrl/Cmd + 滚轮` 缩放仅绑定在编辑区容器内并 `{ passive: false }` 阻止页面整体缩放；`Cmd/Ctrl + = / - / 0` 若担心影响浏览器整体缩放，可限制在编辑器获得焦点时生效。
4. **持久化存储方式**：CrystalMD 的 `editorZoom` / `showLineNumbers` 存在主进程 JSON，在 Lingjing Web 端全部统一存入 `localStorage`（如 `lj-wiki-zoom`、`lj-wiki-line-numbers`、`lj-wiki-tree-width`、`lj-wiki-outline-width`、`lj-wiki-inspector-width`），无需改动后端 API。
5. **保护 Lingjing 既有核心模块**：优化时**不得破坏或删减** Lingjing 独有的实时协同状态指示/在线成员列表、本地缓存冲突恢复横幅、文档级权限（ACL）、版本历史快照、评论区、关系图谱、回收站以及批量迁移/图床管理功能。
