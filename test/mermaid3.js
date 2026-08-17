'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const log = s => fs.appendFileSync('D:/mycode/marktown/test/mermaid.log', s+'\n');
ipcMain.handle('recent:list', ()=>[]); ipcMain.handle('fs:readFile', async(_e,fp)=>({content:fs.readFileSync(fp,'utf8')})); ipcMain.handle('fs:writeFile', async()=>{}); ipcMain.handle('fs:stat', async()=>({})); ipcMain.handle('shell:openExternal', async()=>{}); ipcMain.on('track-open',()=>{});
app.whenReady().then(async()=>{
  fs.writeFileSync('D:/mycode/marktown/test/mermaid.log','');
  const win=new BrowserWindow({show:false,webPreferences:{preload:path.join(__dirname,'..','preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:false}});
  win.webContents.on('console-message',(_e,l,m)=>log('C['+l+'] '+m));
  await win.loadFile(path.join(__dirname,'..','src','index.html'));
  await new Promise(r=>setTimeout(r,500));
  win.webContents.send('open-files',['D:/mycode/marktown/test/medium.md']);
  await new Promise(r=>setTimeout(r,3000));
  const r = await win.webContents.executeJavaScript(`({
    svg: document.querySelectorAll('#preview svg').length,
    mermaidErr: document.querySelectorAll('#preview .mermaid-err').length,
    rendered: document.querySelectorAll('#preview .mermaid-rendered').length
  })`);
  log('AFTER '+JSON.stringify(r));
  app.exit(0);
});

