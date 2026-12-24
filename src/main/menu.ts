import { app, Menu, type MenuItemConstructorOptions } from 'electron';
import type { MenuAction } from '../shared/types.js';

export function installAppMenu(sendAction: (action: MenuAction) => void): void {
  const isMac = process.platform === 'darwin';
  const isDev = !app.isPackaged;

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const, label: '关于 CrystalMD' },
              {
                label: '设置...',
                accelerator: 'CmdOrCtrl+,',
                click: () => sendAction('open-settings'),
              },
              {
                label: 'MCP 与 Agent 接入...',
                click: () => sendAction('open-mcp-settings'),
              },
              {
                label: '检查更新...',
                click: () => sendAction('check-updates'),
              },
              {
                label: '更新设置...',
                click: () => sendAction('update-settings'),
              },
              {
                label: '使用帮助手册...',
                accelerator: 'F1',
                click: () => sendAction('open-help'),
              },
              { type: 'separator' as const },
              {
                label: '切换主题 (系统 / 浅色 / 深色)',
                click: () => sendAction('toggle-theme'),
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const, label: '隐藏 CrystalMD' },
              { role: 'hideOthers' as const, label: '隐藏其他' },
              { role: 'unhide' as const, label: '全部显示' },
              { type: 'separator' as const },
              { role: 'quit' as const, label: '退出 CrystalMD' },
            ],
          },
        ]
      : []),
    {
      label: '文件',
      submenu: [
        {
          label: '新建笔记',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendAction('new-note'),
        },
        {
          label: '打开 Markdown 文件...',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendAction('open-file'),
        },
        {
          label: '打开文件夹工作区...',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => sendAction('open-folder'),
        },
        { type: 'separator' },
        {
          label: '保存',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendAction('save'),
        },
        {
          label: '另存为...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => sendAction('save-as'),
        },
        { type: 'separator' },
        {
          label: '导出为 HTML...',
          click: () => sendAction('export-html'),
        },
        {
          label: '导出为 PDF...',
          click: () => sendAction('export-pdf'),
        },
        { type: 'separator' },
        {
          label: '关闭当前标签页',
          accelerator: 'CmdOrCtrl+W',
          click: () => sendAction('close-tab'),
        },
        ...(isMac ? [] : [{ type: 'separator' as const }, { role: 'quit' as const, label: '退出' }]),
      ],
    },
    {
      label: '编辑',
      submenu: [
        {
          label: '撤销',
          accelerator: 'CmdOrCtrl+Z',
          click: () => sendAction('undo'),
        },
        {
          label: '重做',
          accelerator: 'CmdOrCtrl+Shift+Z',
          click: () => sendAction('redo'),
        },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'pasteAndMatchStyle', label: '粘贴并匹配样式' },
        { role: 'selectAll', label: '全选' },
        { type: 'separator' },
        {
          label: '转到文件 (Quick Open)...',
          accelerator: 'CmdOrCtrl+P',
          click: () => sendAction('quick-open'),
        },
        {
          label: '快速查找笔记...',
          accelerator: 'CmdOrCtrl+K',
          click: () => sendAction('quick-search'),
        },
      ],
    },
    {
      label: '视图',
      submenu: [
        {
          label: '所见即所得模式',
          accelerator: 'CmdOrCtrl+1',
          click: () => sendAction('mode-wysiwyg'),
        },
        {
          label: '分屏编辑模式',
          accelerator: 'CmdOrCtrl+2',
          click: () => sendAction('mode-split'),
        },
        {
          label: '只读预览模式',
          accelerator: 'CmdOrCtrl+3',
          click: () => sendAction('mode-preview'),
        },
        { type: 'separator' },
        {
          label: '展开 / 收起目录树',
          accelerator: 'CmdOrCtrl+\\',
          click: () => sendAction('toggle-tree'),
        },
        {
          label: '展开 / 收起文档大纲',
          accelerator: 'CmdOrCtrl+Shift+\\',
          click: () => sendAction('toggle-outline'),
        },
        {
          label: '展开 / 收起关联面板',
          accelerator: 'CmdOrCtrl+Shift+I',
          click: () => sendAction('toggle-inspector'),
        },
        {
          label: '切换全屏专注模式',
          accelerator: 'CmdOrCtrl+Shift+F',
          click: () => sendAction('toggle-fullscreen'),
        },
        {
          label: '显示 / 隐藏行号',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => sendAction('toggle-line-numbers'),
        },
        { type: 'separator' },
        {
          label: '切换主题外观',
          click: () => sendAction('toggle-theme'),
        },
        ...(isDev
          ? [
              { type: 'separator' as const },
              { role: 'reload' as const, label: '重新加载' },
              { role: 'forceReload' as const, label: '强制重新加载' },
              { role: 'toggleDevTools' as const, label: '开发者工具' },
            ]
          : []),
        { type: 'separator' },
        {
          label: '实际大小 (100%)',
          accelerator: 'CmdOrCtrl+0',
          click: () => sendAction('zoom-reset'),
        },
        {
          label: '放大预览',
          accelerator: 'CmdOrCtrl+=',
          click: () => sendAction('zoom-in'),
        },
        {
          label: '缩小预览',
          accelerator: 'CmdOrCtrl+-',
          click: () => sendAction('zoom-out'),
        },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        ...(isMac
          ? [{ type: 'separator' as const }, { role: 'front' as const, label: '前置全部窗口' }]
          : [{ role: 'close' as const, label: '关闭窗口' }]),
      ],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '使用帮助手册...',
          accelerator: isMac ? 'CmdOrCtrl+Shift+/' : 'F1',
          click: () => sendAction('open-help'),
        },
        { type: 'separator' as const },
        {
          label: '设置...',
          accelerator: 'CmdOrCtrl+,',
          click: () => sendAction('open-settings'),
        },
        {
          label: 'MCP 与 Agent 接入...',
          click: () => sendAction('open-mcp-settings'),
        },
        { type: 'separator' as const },
        {
          label: '检查更新...',
          click: () => sendAction('check-updates'),
        },
        {
          label: '更新设置...',
          click: () => sendAction('update-settings'),
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}
