'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const path=require('path'), fs=require('fs');
ipcMain.handle('recent:list',()=>[]);
ipcMain.handle('fs:readFile',async(_e,fp)=>({content:fs.readFileSync(fp,'utf8'),size:fs.statSync(fp).size,mtime:0}));
ipcMain.handle('fs:writeFile',async()=>{});ipcMain.handle('fs:stat',async()=>({}));ipcMain.handle('shell:openExternal',async()=>{});ipcMain.on('track-open',()=>{});
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:1280,height:860,show:true,webPreferences:{preload:path.join(__dirname,'..','preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:false}});
  await win.loadFile(path.join(__dirname,'..','src','index.html'));
  await new Promise(r=>setTimeout(r,600));
  win.webContents.send('open-files',['D:/mycode/marktown/demo.md']);
  await new Promise(r=>setTimeout(r,1800));
  await win.webContents.executeJavaScript(`setView('wysiwyg'); document.documentElement.setAttribute('data-mode','dark');`);
  await new Promise(r=>setTimeout(r,2000));
  const img=await win.webContents.capturePage();
  fs.writeFileSync('D:/mycode/marktown/test/screenshot-wysiwyg.png', img.toPNG());
  console.log('captured wysiwyg '+img.getSize().width+'x'+img.getSize().height);
  app.exit(0);
});
