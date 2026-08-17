'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const path=require('path'), fs=require('fs');
const log=s=>fs.appendFileSync('D:/mycode/marktown/test/layout.log', s+'\n');
ipcMain.handle('recent:list',()=>[]);
ipcMain.handle('fs:readFile',async(_e,fp)=>({content:fs.readFileSync(fp,'utf8'),size:fs.statSync(fp).size,mtime:0}));
ipcMain.handle('fs:writeFile',async()=>({size:0}));ipcMain.handle('fs:stat',async()=>({}));ipcMain.handle('shell:openExternal',async()=>{});ipcMain.on('track-open',()=>{});
app.whenReady().then(async()=>{
  fs.writeFileSync('D:/mycode/marktown/test/layout.log','');
  const win=new BrowserWindow({width:1280,height:860,show:true,webPreferences:{preload:path.join(__dirname,'..','preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:false}});
  win.webContents.on('console-message',(_e,l,m)=>{ if(l>=2) log('C['+l+'] '+m); });
  await win.loadFile(path.join(__dirname,'..','src','index.html'));
  await new Promise(r=>setTimeout(r,600));
  win.webContents.send('open-files',['D:/mycode/marktown/demo.md']);
  await new Promise(r=>setTimeout(r,2000));
  const r=await win.webContents.executeJavaScript(`(function(){
    const rect=id=>{const e=document.getElementById(id);if(!e)return null;const b=e.getBoundingClientRect();return {w:Math.round(b.width),h:Math.round(b.height),x:Math.round(b.x),y:Math.round(b.y),display:getComputedStyle(e).display};};
    return { titlebar:rect('titlebar'), toolbar:rect('toolbar'), workspace:rect('workspace'), statusbar:rect('statusbar'),
      editor:rect('editor'), preview:rect('preview'), sidebar:rect('sidebar'), tabs:rect('tabs'),
      emptyHidden: document.getElementById('empty-state').classList.contains('hidden'),
      previewText: document.getElementById('preview').innerText.slice(0,80),
      bodyScroll: document.body.scrollWidth>document.body.clientWidth };
  })()`);
  log('LAYOUT '+JSON.stringify(r));
  app.exit(0);
});
