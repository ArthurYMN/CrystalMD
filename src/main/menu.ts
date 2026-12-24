import { app, Menu, type MenuItemConstructorOptions } from 'electron';
import { getMenuStrings, type AppLocale } from '../shared/i18n.js';
import type { MenuAction } from '../shared/types.js';

export function installAppMenu(
  sendAction: (action: MenuAction) => void,
  locale: AppLocale = 'zh-CN'
): void {
  const isMac = process.platform === 'darwin';
  const isDev = !app.isPackaged;
  const s = getMenuStrings(locale);

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const, label: s.about },
              {
                label: s.settings,
                accelerator: 'CmdOrCtrl+,',
                click: () => sendAction('open-settings'),
              },
              {
                label: s.mcpSettings,
                click: () => sendAction('open-mcp-settings'),
              },
              {
                label: s.checkUpdates,
                click: () => sendAction('check-updates'),
              },
              {
                label: s.updateSettings,
                click: () => sendAction('update-settings'),
              },
              {
                label: s.helpManual,
                accelerator: 'F1',
                click: () => sendAction('open-help'),
              },
              { type: 'separator' as const },
              {
                label: s.toggleTheme,
                click: () => sendAction('toggle-theme'),
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const, label: s.hide },
              { role: 'hideOthers' as const, label: s.hideOthers },
              { role: 'unhide' as const, label: s.unhide },
              { type: 'separator' as const },
              { role: 'quit' as const, label: s.quit },
            ],
          },
        ]
      : []),
    {
      label: s.file,
      submenu: [
        {
          label: s.newNote,
          accelerator: 'CmdOrCtrl+N',
          click: () => sendAction('new-note'),
        },
        {
          label: s.openFile,
          accelerator: 'CmdOrCtrl+O',
          click: () => sendAction('open-file'),
        },
        {
          label: s.openFolder,
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => sendAction('open-folder'),
        },
        { type: 'separator' },
        {
          label: s.save,
          accelerator: 'CmdOrCtrl+S',
          click: () => sendAction('save'),
        },
        {
          label: s.saveAs,
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => sendAction('save-as'),
        },
        { type: 'separator' },
        {
          label: s.exportHtml,
          click: () => sendAction('export-html'),
        },
        {
          label: s.exportPdf,
          click: () => sendAction('export-pdf'),
        },
        { type: 'separator' },
        {
          label: s.closeTab,
          accelerator: 'CmdOrCtrl+W',
          click: () => sendAction('close-tab'),
        },
        ...(isMac ? [] : [{ type: 'separator' as const }, { role: 'quit' as const, label: s.quit }]),
      ],
    },
    {
      label: s.edit,
      submenu: [
        {
          label: s.undo,
          accelerator: 'CmdOrCtrl+Z',
          click: () => sendAction('undo'),
        },
        {
          label: s.redo,
          accelerator: 'CmdOrCtrl+Shift+Z',
          click: () => sendAction('redo'),
        },
        { type: 'separator' },
        { role: 'cut', label: s.cut },
        { role: 'copy', label: s.copy },
        { role: 'paste', label: s.paste },
        { role: 'pasteAndMatchStyle', label: s.pasteMatch },
        { role: 'selectAll', label: s.selectAll },
        { type: 'separator' },
        {
          label: s.quickOpen,
          accelerator: 'CmdOrCtrl+P',
          click: () => sendAction('quick-open'),
        },
        {
          label: s.quickSearch,
          accelerator: 'CmdOrCtrl+K',
          click: () => sendAction('quick-search'),
        },
      ],
    },
    {
      label: s.view,
      submenu: [
        {
          label: s.modeWysiwyg,
          accelerator: 'CmdOrCtrl+1',
          click: () => sendAction('mode-wysiwyg'),
        },
        {
          label: s.modeSplit,
          accelerator: 'CmdOrCtrl+2',
          click: () => sendAction('mode-split'),
        },
        {
          label: s.modePreview,
          accelerator: 'CmdOrCtrl+3',
          click: () => sendAction('mode-preview'),
        },
        { type: 'separator' },
        {
          label: s.toggleTree,
          accelerator: 'CmdOrCtrl+\\',
          click: () => sendAction('toggle-tree'),
        },
        {
          label: s.toggleOutline,
          accelerator: 'CmdOrCtrl+Shift+\\',
          click: () => sendAction('toggle-outline'),
        },
        {
          label: s.toggleInspector,
          accelerator: 'CmdOrCtrl+Shift+I',
          click: () => sendAction('toggle-inspector'),
        },
        {
          label: s.toggleFullscreen,
          accelerator: 'CmdOrCtrl+Shift+F',
          click: () => sendAction('toggle-fullscreen'),
        },
        {
          label: s.toggleLineNumbers,
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => sendAction('toggle-line-numbers'),
        },
        { type: 'separator' },
        {
          label: s.toggleTheme,
          click: () => sendAction('toggle-theme'),
        },
        ...(isDev
          ? [
              { type: 'separator' as const },
              { role: 'reload' as const, label: s.reload },
              { role: 'forceReload' as const, label: s.forceReload },
              { role: 'toggleDevTools' as const, label: s.devTools },
            ]
          : []),
        { type: 'separator' },
        {
          label: s.zoomReset,
          accelerator: 'CmdOrCtrl+0',
          click: () => sendAction('zoom-reset'),
        },
        {
          label: s.zoomIn,
          accelerator: 'CmdOrCtrl+=',
          click: () => sendAction('zoom-in'),
        },
        {
          label: s.zoomOut,
          accelerator: 'CmdOrCtrl+-',
          click: () => sendAction('zoom-out'),
        },
      ],
    },
    {
      label: s.window,
      submenu: [
        { role: 'minimize', label: s.minimize },
        { role: 'zoom', label: s.zoom },
        ...(isMac
          ? [{ type: 'separator' as const }, { role: 'front' as const, label: s.front }]
          : [{ role: 'close' as const, label: s.closeWindow }]),
      ],
    },
    {
      label: s.help,
      submenu: [
        {
          label: s.helpManual,
          accelerator: isMac ? 'CmdOrCtrl+Shift+/' : 'F1',
          click: () => sendAction('open-help'),
        },
        { type: 'separator' as const },
        {
          label: s.settings,
          accelerator: 'CmdOrCtrl+,',
          click: () => sendAction('open-settings'),
        },
        {
          label: s.mcpSettings,
          click: () => sendAction('open-mcp-settings'),
        },
        { type: 'separator' as const },
        {
          label: s.checkUpdates,
          click: () => sendAction('check-updates'),
        },
        {
          label: s.updateSettings,
          click: () => sendAction('update-settings'),
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}
