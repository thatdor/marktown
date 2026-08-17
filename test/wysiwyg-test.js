'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const path=require('path'), fs=require('fs');
const log=s=>fs.appendFileSync('D:/mycode/marktown/test/wysiwyg.log', s+'\n');
const demo=fs.readFileSync('D:/mycode/marktown/demo.md','utf8');
ipcMain.handle('recent:list',()=>[]);
ipcMain.handle('fs:readFile',async(_e,fp)=>({content:fs.readFileSync(fp,'utf8'),size:fs.statSync(fp).size,mtime:0}));
ipcMain.handle('fs:writeFile',async()=>{});ipcMain.handle('fs:stat',async()=>({}));ipcMain.handle('shell:openExternal',async()=>{});ipcMain.on('track-open',()=>{});
app.whenReady().then(async()=>{
  fs.writeFileSync('D:/mycode/marktown/test/wysiwyg.log','');
  const win=new BrowserWindow({show:false,webPreferences:{preload:path.join(__dirname,'..','preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:false}});
  win.webContents.on('console-message',(_e,l,m)=>{ if(l>=2) log('C['+l+'] '+m); });
  await win.loadFile(path.join(__dirname,'..','src','index.html'));
  await new Promise(r=>setTimeout(r,600));
  win.webContents.send('open-files',['D:/mycode/marktown/demo.md']);
  await new Promise(r=>setTimeout(r,1500));
  // 切到 WYSIWYG
  await win.webContents.executeJavaScript(`setView('wysiwyg')`);
  await new Promise(r=>setTimeout(r,2000));
  const r1=await win.webContents.executeJavaScript(`({
    bodyHasView: document.body.className.includes('view-wysiwyg'),
    wysiwygLen: document.getElementById('wysiwyg').innerHTML.length,
    atomic: document.querySelectorAll('#wysiwyg .mw-atomic').length,
    mathAtomic: document.querySelectorAll('#wysiwyg .mw-atomic[data-kind="math"],#wysiwyg .mw-atomic[data-kind="mathblock"]').length,
    mermaidAtomic: document.querySelectorAll('#wysiwyg .mw-mermaid-block').length,
    mermaidSvg: document.querySelectorAll('#wysiwyg svg').length,
    headings: document.querySelectorAll('#wysiwyg h1,h2,h3').length,
    editorHidden: getComputedStyle(document.getElementById('editor-pane')).display==='none'
  })`);
  log('WYSIWYG_RENDER '+JSON.stringify(r1));
  // 往返序列化（未编辑，应尽量还原）
  const r2=await win.webContents.executeJavaScript(`({
    orig: (function(){const t=currentTab();return t.content;})().length,
    ser: domToMarkdown().length,
    diff: domToMarkdown() !== currentTab().content
  })`);
  log('ROUNDTRIP '+JSON.stringify(r2));
  // 模拟编辑：向第一个段落追加文字，触发 input
  const r3=await win.webContents.executeJavaScript(`(async function(){
    const p=document.querySelector('#wysiwyg p');
    if(!p) return {err:'no p'};
    const r=document.createRange(); r.selectNodeContents(p); r.collapse(false);
    const sel=window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    const text=document.createTextNode('WYSIWYG-EDIT-MARKER');
    p.appendChild(text);
    p.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(res=>setTimeout(res,600));
    const t=currentTab();
    return {contentHasMarker: t.content.includes('WYSIWYG-EDIT-MARKER'), dirty: t.dirty};
  })()`);
  log('EDIT '+JSON.stringify(r3));
  app.exit(0);
});
