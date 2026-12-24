export type AppLocale = 'zh-CN' | 'en';

export function normalizeLocale(input: unknown): AppLocale {
  if (typeof input === 'string' && input.toLowerCase().startsWith('en')) {
    return 'en';
  }
  return 'zh-CN';
}

export interface MenuStrings {
  about: string;
  settings: string;
  mcpSettings: string;
  checkUpdates: string;
  updateSettings: string;
  helpManual: string;
  toggleTheme: string;
  hide: string;
  hideOthers: string;
  unhide: string;
  quit: string;
  file: string;
  newNote: string;
  openFile: string;
  openFolder: string;
  save: string;
  saveAs: string;
  exportHtml: string;
  exportPdf: string;
  closeTab: string;
  edit: string;
  undo: string;
  redo: string;
  cut: string;
  copy: string;
  paste: string;
  pasteMatch: string;
  selectAll: string;
  quickOpen: string;
  quickSearch: string;
  view: string;
  modeWysiwyg: string;
  modeSplit: string;
  modePreview: string;
  toggleTree: string;
  toggleOutline: string;
  toggleInspector: string;
  toggleFullscreen: string;
  toggleLineNumbers: string;
  reload: string;
  forceReload: string;
  devTools: string;
  zoomReset: string;
  zoomIn: string;
  zoomOut: string;
  window: string;
  minimize: string;
  zoom: string;
  front: string;
  closeWindow: string;
  help: string;
}

const MENU_ZH: MenuStrings = {
  about: '关于 CrystalMD',
  settings: '设置...',
  mcpSettings: 'MCP 与 Agent 接入...',
  checkUpdates: '检查更新...',
  updateSettings: '更新设置...',
  helpManual: '使用帮助手册...',
  toggleTheme: '切换主题 (系统 / 浅色 / 深色)',
  hide: '隐藏 CrystalMD',
  hideOthers: '隐藏其他',
  unhide: '全部显示',
  quit: '退出 CrystalMD',
  file: '文件',
  newNote: '新建笔记',
  openFile: '打开 Markdown 文件...',
  openFolder: '打开文件夹工作区...',
  save: '保存',
  saveAs: '另存为...',
  exportHtml: '导出为 HTML...',
  exportPdf: '导出为 PDF...',
  closeTab: '关闭当前标签页',
  edit: '编辑',
  undo: '撤销',
  redo: '重做',
  cut: '剪切',
  copy: '复制',
  paste: '粘贴',
  pasteMatch: '粘贴并匹配样式',
  selectAll: '全选',
  quickOpen: '转到文件 (Quick Open)...',
  quickSearch: '快速查找笔记...',
  view: '视图',
  modeWysiwyg: '所见即所得模式',
  modeSplit: '分屏编辑模式',
  modePreview: '只读预览模式',
  toggleTree: '展开 / 收起目录树',
  toggleOutline: '展开 / 收起文档大纲',
  toggleInspector: '展开 / 收起关联面板',
  toggleFullscreen: '切换全屏专注模式',
  toggleLineNumbers: '显示 / 隐藏行号',
  reload: '重新加载',
  forceReload: '强制重新加载',
  devTools: '开发者工具',
  zoomReset: '实际大小 (100%)',
  zoomIn: '放大预览',
  zoomOut: '缩小预览',
  window: '窗口',
  minimize: '最小化',
  zoom: '缩放',
  front: '前置全部窗口',
  closeWindow: '关闭窗口',
  help: '帮助',
};

const MENU_EN: MenuStrings = {
  about: 'About CrystalMD',
  settings: 'Settings...',
  mcpSettings: 'MCP & Agent Setup...',
  checkUpdates: 'Check for Updates...',
  updateSettings: 'Update Settings...',
  helpManual: 'Help Manual...',
  toggleTheme: 'Toggle Theme (System / Light / Dark)',
  hide: 'Hide CrystalMD',
  hideOthers: 'Hide Others',
  unhide: 'Show All',
  quit: 'Quit CrystalMD',
  file: 'File',
  newNote: 'New Note',
  openFile: 'Open Markdown File...',
  openFolder: 'Open Folder Workspace...',
  save: 'Save',
  saveAs: 'Save As...',
  exportHtml: 'Export as HTML...',
  exportPdf: 'Export as PDF...',
  closeTab: 'Close Current Tab',
  edit: 'Edit',
  undo: 'Undo',
  redo: 'Redo',
  cut: 'Cut',
  copy: 'Copy',
  paste: 'Paste',
  pasteMatch: 'Paste and Match Style',
  selectAll: 'Select All',
  quickOpen: 'Go to File (Quick Open)...',
  quickSearch: 'Search Workspace...',
  view: 'View',
  modeWysiwyg: 'WYSIWYG Mode',
  modeSplit: 'Split Source Mode',
  modePreview: 'Read-only Preview Mode',
  toggleTree: 'Toggle Folder Tree',
  toggleOutline: 'Toggle Document Outline',
  toggleInspector: 'Toggle Inspector Panel',
  toggleFullscreen: 'Toggle Focus Fullscreen',
  toggleLineNumbers: 'Toggle Line Numbers',
  reload: 'Reload',
  forceReload: 'Force Reload',
  devTools: 'Toggle Developer Tools',
  zoomReset: 'Actual Size (100%)',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  window: 'Window',
  minimize: 'Minimize',
  zoom: 'Zoom',
  front: 'Bring All to Front',
  closeWindow: 'Close Window',
  help: 'Help',
};

export function getMenuStrings(locale: AppLocale): MenuStrings {
  return locale === 'en' ? MENU_EN : MENU_ZH;
}

export const UI_COPY = {
  'zh-CN': {
    common: {
      close: '关闭对话框',
      cancel: '取消',
      clear: '清空',
      copy: '复制',
      copied: '已复制',
      confirm: '确认',
      undo: '撤销',
      charsUnit: '字',
    },
    titleBar: {
      quickOpen: '转到文件',
      quickOpenTip: '转到文件 (Quick Open)',
      search: '查找',
      searchTip: '快速查找笔记',
      updateCheckTip: '检查软件更新',
      updateReady: '重启更新',
      updateStatusAria: '软件更新状态',
      themeDark: '外观：深色（点击切换）',
      themeLight: '外观：浅色（点击切换）',
      themeSystem: '外观：跟随系统（点击切换）',
      helpTip: '帮助手册',
      settingsTip: '设置',
      settingsTipMcp: '设置（MCP 服务运行中）',
      inspectorTip: '关联与文件属性',
      tabsAria: '文档标签页',
      dirtyTitle: '有未保存改动',
      closeTabPrefix: '关闭 ',
      newNote: '新建笔记',
    },
    welcome: {
      tagline: '本地 Markdown 创作空间 · 棱镜排版 · 双向图谱 · 极速大纲',
      newNoteTitle: '新建本地笔记',
      newNoteSub: '立即开始书写并保存为 .md',
      openFileTitle: '打开 Markdown 文件',
      openFileSub: '支持拖入或设为系统默认打开方式',
      openFolderTitle: '打开文件夹工作区',
      openFolderSub: '统一管理多级目录与双向链接',
      recentFolders: '最近文件夹',
      recentFiles: '最近文件',
      clearAllFoldersTip: '清空全部最近文件夹记录',
      clearAllFilesTip: '清空全部最近文件记录',
      removeItemTip: '删除此条记录',
      emptyFolders: '暂无最近文件夹记录',
      emptyFiles: '暂无最近文件记录',
    },
    agentBubble: {
      undoTitle: '撤销 Agent 修改并恢复原文',
      acceptTitle: '确认保留本次修改并清除高亮',
    },
    trashModal: {
      titleDir: '移出目录到废纸篓',
      titleFile: '移出笔记到废纸篓',
      confirmPrefix: '确定将',
      dir: '文件夹',
      file: '文件',
      confirmSuffix: '移入系统废纸篓吗？',
      hint: '操作将调用系统回收站机制，后续仍可在系统废纸篓 / 回收站中找回。',
      working: '处理中...',
      ok: '确认移入废纸篓',
    },
    updateModal: {
      title: '软件更新',
      currentVersion: '当前客户端版本',
      channelAndKey: '更新通道 / 签名指纹',
      customSource: '自定义更新源',
      officialSource: '官方更新服务',
      checking: '正在检测最新版本...',
      upToDate: '当前已是最新版本',
      idleHint: '点击下方「检查更新」即可核对最新版本（内置 Ed25519 数字签名与 SHA-512 完整性校验）。',
      newVersionPrefix: '发现新版本 v',
      mandatory: '建议立即更新',
      unsupportedPlatformPrefix: '暂未发布适配当前系统平台（',
      unsupportedPlatformSuffix: '）的安装包。',
      downloading: '正在下载并校验 SHA-512...',
      openSettings: '更新设置',
      skipVersion: '跳过此版本',
      checkNow: '检查更新',
      downloadNow: '下载更新',
      installRestart: '立即安装并重启',
    },
  },
  en: {
    common: {
      close: 'Close dialog',
      cancel: 'Cancel',
      clear: 'Clear',
      copy: 'Copy',
      copied: 'Copied',
      confirm: 'Accept',
      undo: 'Undo',
      charsUnit: 'chars',
    },
    titleBar: {
      quickOpen: 'Go to File',
      quickOpenTip: 'Go to File (Quick Open)',
      search: 'Search',
      searchTip: 'Search Workspace',
      updateCheckTip: 'Check for Updates',
      updateReady: 'Restart',
      updateStatusAria: 'Software update status',
      themeDark: 'Theme: Dark (click to cycle)',
      themeLight: 'Theme: Light (click to cycle)',
      themeSystem: 'Theme: System (click to cycle)',
      helpTip: 'Help Manual',
      settingsTip: 'Settings',
      settingsTipMcp: 'Settings (MCP Server Running)',
      inspectorTip: 'Links & File Properties',
      tabsAria: 'Document tabs',
      dirtyTitle: 'Unsaved changes',
      closeTabPrefix: 'Close ',
      newNote: 'New Note',
    },
    welcome: {
      tagline: 'Local-first Markdown Studio · Prism Typography · Backlinks · Outline',
      newNoteTitle: 'New Local Note',
      newNoteSub: 'Start writing and save as .md',
      openFileTitle: 'Open Markdown File',
      openFileSub: 'Drag & drop or set as default viewer',
      openFolderTitle: 'Open Folder Workspace',
      openFolderSub: 'Organize nested notes & wikilinks',
      recentFolders: 'Recent Folders',
      recentFiles: 'Recent Files',
      clearAllFoldersTip: 'Clear all recent folders',
      clearAllFilesTip: 'Clear all recent files',
      removeItemTip: 'Remove from history',
      emptyFolders: 'No recent folders yet',
      emptyFiles: 'No recent files yet',
    },
    agentBubble: {
      undoTitle: 'Revert Agent edit and restore original text',
      acceptTitle: 'Accept edit and clear highlight',
    },
    trashModal: {
      titleDir: 'Move Folder to Trash',
      titleFile: 'Move Note to Trash',
      confirmPrefix: 'Move ',
      dir: 'folder ',
      file: 'note ',
      confirmSuffix: ' to the system Trash?',
      hint: 'Files are moved to your OS Trash / Recycle Bin and can be restored anytime.',
      working: 'Moving...',
      ok: 'Move to Trash',
    },
    updateModal: {
      title: 'Software Updates',
      currentVersion: 'Current Version',
      channelAndKey: 'Channel / Signature Key',
      customSource: 'Custom Update Source',
      officialSource: 'Official Update Service',
      checking: 'Checking for updates...',
      upToDate: 'You are up to date',
      idleHint: 'Click "Check Now" to look for releases (verified with Ed25519 signature & SHA-512).',
      newVersionPrefix: 'Update available: v',
      mandatory: 'Recommended',
      unsupportedPlatformPrefix: 'No package published yet for your platform (',
      unsupportedPlatformSuffix: ').',
      downloading: 'Downloading & verifying SHA-512...',
      openSettings: 'Update Settings',
      skipVersion: 'Skip This Version',
      checkNow: 'Check Now',
      downloadNow: 'Download Update',
      installRestart: 'Install & Restart',
    },
  },
} as const;
