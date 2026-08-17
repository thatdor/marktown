'use strict';
// Marktown - Electron 主进程
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const MAX_READ = 64 * 1024 * 1024; // 单文件最多读取 64MB，防止异常大文件卡死

let mainWindow = null;
let pendingOpenFiles = []; // macOS open-file 事件可能在窗口就绪前到达
const recentFiles = []; // 会话内"最近打开"列表

function createWindow(initialFiles) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#1f1f24',
    show: false,
    title: 'Marktown',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.webContents.on('did-finish-load', () => {
    const files = initialFiles.concat(pendingOpenFiles);
    pendingOpenFiles = [];
    if (files.length) {
      mainWindow.webContents.send('open-files', files);
    }
  });

  mainWindow.on('closed', () => { mainWindow = null; });

  // 拦截新窗口（target=_blank 等）用系统浏览器打开
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ---------- IPC：文件操作 ----------
ipcMain.handle('dialog:openFiles', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '打开 Markdown 文件',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });
  if (res.canceled) return [];
  return res.filePaths;
});

ipcMain.handle('dialog:saveAs', async (_e, defaultName) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: '另存为',
    defaultPath: defaultName || 'untitled.md',
    filters: [
      { name: 'Markdown', extensions: ['md', 'markdown'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });
  if (res.canceled || !res.filePath) return null;
  return res.filePath;
});

ipcMain.handle('fs:readFile', async (_e, filePath) => {
  const p = path.resolve(filePath);
  const st = await fsp.stat(p);
  if (st.size > MAX_READ) throw new Error('文件过大（超过 64MB），无法打开');
  const buf = await fsp.readFile(p);
  let text = buf.toString('utf8');
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1); // 去 BOM
  return { content: text, size: st.size, mtime: st.mtimeMs };
});

ipcMain.handle('fs:writeFile', async (_e, filePath, content) => {
  const p = path.resolve(filePath);
  await fsp.writeFile(p, content, 'utf8');
  return { size: Buffer.byteLength(content, 'utf8') };
});

ipcMain.handle('fs:stat', async (_e, filePath) => {
  const st = await fsp.stat(path.resolve(filePath));
  return { size: st.size, mtime: st.mtimeMs };
});

ipcMain.handle('recent:list', () => recentFiles.slice());

ipcMain.handle('shell:openExternal', async (_e, url) => {
  if (url.startsWith('http:') || url.startsWith('https:')) shell.openExternal(url);
});

ipcMain.on('track-open', (_e, filePath) => {
  if (!filePath) return;
  const i = recentFiles.indexOf(filePath);
  if (i >= 0) recentFiles.splice(i, 1);
  recentFiles.unshift(filePath);
  if (recentFiles.length > 12) recentFiles.pop();
});

// ---------- 菜单 ----------
function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '新建', accelerator: 'CmdOrCtrl+N', click: () => mainWindow && mainWindow.webContents.send('menu:new') },
        { label: '打开…', accelerator: 'CmdOrCtrl+O', click: () => mainWindow && mainWindow.webContents.send('menu:open') },
        { label: '保存', accelerator: 'CmdOrCtrl+S', click: () => mainWindow && mainWindow.webContents.send('menu:save') },
        { label: '另存为…', accelerator: 'CmdOrCtrl+Shift+S', click: () => mainWindow && mainWindow.webContents.send('menu:saveAs') },
        { type: 'separator' },
        { label: '关闭标签页', accelerator: 'CmdOrCtrl+W', click: () => mainWindow && mainWindow.webContents.send('menu:closeTab') },
        { type: 'separator' },
        { label: '退出', role: 'quit' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销', role: 'undo' },
        { label: '重做', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { label: '全选', role: 'selectAll' },
        { type: 'separator' },
        { label: '查找与替换…', accelerator: 'CmdOrCtrl+F', click: () => mainWindow && mainWindow.webContents.send('menu:find') }
      ]
    },
    {
      label: '视图',
      submenu: [
        { label: '切换侧栏', accelerator: 'CmdOrCtrl+\\', click: () => mainWindow && mainWindow.webContents.send('menu:toggleSidebar') },
        { label: '切换预览', accelerator: 'CmdOrCtrl+Shift+P', click: () => mainWindow && mainWindow.webContents.send('menu:togglePreview') },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    { label: '窗口', submenu: [{ role: 'minimize' }, { role: 'close' }] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- 命令行参数收集文件 ----------
function collectArgvFiles(argv) {
  const out = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (!a || a.startsWith('-')) continue;
    const p = path.resolve(a);
    let st;
    try { st = fs.statSync(p); } catch (e) { continue; }
    if (st.isFile()) out.push(p); // 只收集常规文件，跳过目录（如应用路径本身）
  }
  return out;
}

// ---------- 启动 ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      const files = collectArgvFiles(argv);
      if (files.length) mainWindow.webContents.send('open-files', files);
    }
  });

  app.on('open-file', (_e, filePath) => {
    _e.preventDefault();
    if (mainWindow && mainWindow.webContents) {
      mainWindow.webContents.send('open-files', [filePath]);
    } else {
      pendingOpenFiles.push(filePath);
    }
  });

  app.whenReady().then(() => {
    buildMenu();
    const files = collectArgvFiles(process.argv);
    createWindow(files);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow([]);
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
