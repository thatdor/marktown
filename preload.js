'use strict';
// Marktown - 预加载脚本：通过 contextBridge 安全暴露能力给渲染进程
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('mt', {
  openDialog: () => ipcRenderer.invoke('dialog:openFiles'),
  saveAsDialog: (defaultName) => ipcRenderer.invoke('dialog:saveAs', defaultName),
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('fs:writeFile', filePath, content),
  stat: (filePath) => ipcRenderer.invoke('fs:stat', filePath),
  getRecent: () => ipcRenderer.invoke('recent:list'),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  trackOpen: (filePath) => ipcRenderer.send('track-open', filePath),
  // 拖拽文件时获取真实路径
  getPathForFile: (file) => webUtils.getPathForFile(file),
  onOpenFiles: (cb) => ipcRenderer.on('open-files', (_e, files) => cb(files)),
  onMenu: (cb) => {
    const names = ['new', 'open', 'save', 'saveAs', 'closeTab', 'find', 'toggleSidebar', 'togglePreview'];
    const handler = (_e, name) => cb(name);
    names.forEach((n) => ipcRenderer.on('menu:' + n, handler));
  }
});
