'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const log = s => fs.appendFileSync('D:/mycode/marktown/test/bigtest.log', s+'\n');
ipcMain.handle('recent:list', ()=>[]); ipcMain.handle('fs:readFile', async(_e,fp)=>({content:fs.readFileSync(fp,'utf8'),size:fs.statSync(fp).size})); ipcMain.handle('fs:writeFile', async()=>{}); ipcMain.handle('fs:stat', async()=>({})); ipcMain.handle('shell:openExternal', async()=>{}); ipcMain.on('track-open',()=>{});
app.whenReady().then(async()=>{
  fs.writeFileSync('D:/mycode/marktown/test/bigtest.log','');
  const win=new BrowserWindow({show:false,webPreferences:{preload:path.join(__dirname,'..','preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:false}});
  win.webContents.on('console-message',(_e,l,m)=>log('C['+l+'] '+m));
  await win.loadFile(path.join(__dirname,'..','src','index.html'));
  await new Promise(r=>setTimeout(r,500));
  const t0=Date.now();
  win.webContents.send('open-files',['D:/mycode/marktown/test/big.md']);
  let r=null;
  for(let i=0;i<40;i++){
    await new Promise(r=>setTimeout(r,200));
    try {
      r=await Promise.race([
        win.webContents.executeJavaScript(`({resp:1, ls:!document.getElementById('large-screen').classList.contains('hidden'), ed:document.getElementById('editor').value.length, tab:document.querySelectorAll('.tab').length})`),
        new Promise(res=>setTimeout(()=>res('BLOCKED'),300))
      ]);
      if(r!=='BLOCKED' && r.ls) break;
    } catch(e){ log('EXECERR'); }
  }
  log('RESP_MS='+(Date.now()-t0));
  log('RESULT='+JSON.stringify(r));
  app.exit(0);
});
setTimeout(()=>{ fs.appendFileSync('D:/mycode/marktown/test/bigtest.log','WATCHDOG\n'); app.exit(2); }, 20000);
