'use strict';
// 复用与生产一致的最小 IPC 处理器后测量性能
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const bigFile = process.argv[process.argv.indexOf('--file') + 1] || path.join(__dirname, 'medium.md');
const logPath = path.join(__dirname, 'result.log');
const log = (s) => fs.appendFileSync(logPath, s + '\n');
let win;

// 与 main.js 一致的处理器
ipcMain.handle('recent:list', () => []);
ipcMain.handle('fs:readFile', async (_e, fp) => {
  const p = path.resolve(fp); const st = await fsp.stat(p);
  let text = (await fsp.readFile(p)).toString('utf8');
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  return { content: text, size: st.size, mtime: st.mtimeMs };
});
ipcMain.handle('fs:writeFile', async (_e, fp, c) => { await fsp.writeFile(fp, c, 'utf8'); return { size: Buffer.byteLength(c, 'utf8') }; });
ipcMain.handle('fs:stat', async (_e, fp) => { const st = await fsp.stat(path.resolve(fp)); return { size: st.size, mtime: st.mtimeMs }; });
ipcMain.handle('shell:openExternal', async () => {});
ipcMain.on('track-open', () => {});
ipcMain.handle('dialog:openFiles', () => []);
ipcMain.handle('dialog:saveAs', () => null);

async function main() {
  try {
    fs.writeFileSync(logPath, '');
    win = new BrowserWindow({ width: 1000, height: 700, show: false, webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false } });
    win.webContents.on('console-message', (_e, level, message) => log('CONSOLE[' + level + '] ' + message));
    await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
    log('PAGE_LOADED');
    await new Promise(r => setTimeout(r, 600));
    const t0 = Date.now();
    win.webContents.send('open-files', [bigFile]);
    // 轮询读取，最多 20s
    let last = null;
    for (let i = 0; i < 100; i++) {
      await new Promise(r => setTimeout(r, 200));
      try {
        last = await Promise.race([
          win.webContents.executeJavaScript('({ed:document.getElementById("editor").value.length,pv:document.getElementById("preview").innerHTML.length})'),
          new Promise(res => setTimeout(() => res('PEND'), 500))
        ]);
        if (last !== 'PEND' && last.ed > 20000 && last.pv > 0) break;
      } catch (e) { log('EXECERR ' + e.message); }
    }
    log('LOAD_MS=' + (Date.now() - t0));
    log('LAST=' + JSON.stringify(last));
    await new Promise(r => setTimeout(r, 1200));
    const final = await win.webContents.executeJavaScript(`({
      headings: document.querySelectorAll('#preview h2').length,
      mermaid: document.querySelectorAll('#preview svg').length,
      tabs: document.querySelectorAll('.tab').length,
      largeHint: !!document.querySelector('#btn-force-preview'),
      errors: document.querySelectorAll('.mermaid-err').length
    })`);
    log('TOTAL_MS=' + (Date.now() - t0));
    log('FINAL=' + JSON.stringify(final));
  } catch (e) { log('FATAL ' + (e && e.stack || e)); }
  finally { app.exit(0); }
}
app.whenReady().then(main);
setTimeout(() => { fs.appendFileSync(logPath, 'WATCHDOG\n'); app.exit(2); }, 25000);


