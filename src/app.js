'use strict';
/* ================= Marktown 渲染进程 ================= */

/* ---------- 全局状态 ---------- */
const state = {
  tabs: [],                 // {id,title,path,content,dirty,selStart,selEnd,scrollTop,previewScroll,lineCount}
  activeId: null,
  docSeq: 0,
  view: 'split',            // split | editor | preview
  outlineOpen: true,
  find: { term: '', matches: [], index: -1, lastQuery: '' },
  theme: {
    mode: 'auto',           // auto|light|dark
    accent: '#6366f1',
    scale: 100,
    editorFontSize: 15,
    contentWidth: 820,
    codeTheme: 'atom-dark'
  },
  renderTimer: null,
  gutterTimer: null,
  mermaidTimer: null,
  lastMermaidHtml: null,
  mermaidCache: {},
  wysiwygTimer: null,
  atomicTarget: null
};

const ACCENTS = ['#6366f1','#3b82f6','#06b6d4','#14b8a6','#22c55e','#f59e0b','#f97316','#ef4444','#ec4899','#a855f7'];
const LARGE_PREVIEW_LIMIT = 800000;   // 超过该字符数，预览默认不整页渲染，避免大文件卡顿
const LARGE_COUNT_LIMIT = 200000;     // 超过该字符数，状态栏跳过逐词统计
const MAX_MERMAID_RENDER = 20;        // 大文件下最多渲染的 Mermaid 图数量
const MAX_EDITOR_SIZE = 10 * 1024 * 1024; // 超过该字节数的文件不默认灌入 textarea，避免卡死

/* ---------- DOM 缓存 ---------- */
let $ = (s) => document.querySelector(s);
const els = {
  tabs: $('#tabs'), editor: $('#editor'), gutter: $('#gutter'), preview: $('#preview'),
  outline: $('#outline'), statusPath: $('#sb-path'), statusCursor: $('#sb-cursor'),
  statusCount: $('#sb-count'), empty: $('#empty-state'), sidebar: $('#sidebar'),
  findbar: $('#findbar'), findInput: $('#find-input'), replaceInput: $('#replace-input'),
  findCount: $('#find-count'),
  toast: $('#toast-container'),
  confirmModal: $('#modal-confirm'),
  confirmText: $('#confirm-text'),
  largeScreen: $('#large-screen'),
  largeSize: $('#large-size'),
  wysiwyg: $('#wysiwyg'),
  atomicInput: $('#atomic-input')
};

/* ================= 主题 ================= */
function applyTheme() {
  const t = state.theme;
  const html = document.documentElement;
  const resolvedMode = t.mode === 'auto'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : t.mode;
  html.setAttribute('data-mode', resolvedMode);
  html.setAttribute('data-code', t.codeTheme);
  html.style.setProperty('--ui-scale', (t.scale / 100).toFixed(2));
  html.style.setProperty('--accent', t.accent);
  html.style.setProperty('--accent-soft', hexToRgba(t.accent, resolvedMode === 'dark' ? .28 : .14));
  els.editor.style.fontSize = t.editorFontSize + 'px';
  els.gutter.style.fontSize = t.editorFontSize + 'px';
  els.gutter.style.lineHeight = (t.editorFontSize * 1.65).toFixed(2) + 'px';
  els.editor.style.lineHeight = (t.editorFontSize * 1.65).toFixed(2) + 'px';
  const mb = $('.markdown-body');
  if (mb) mb.style.maxWidth = t.contentWidth + 'px';
  // 同步 mermaid 主题色
  try {
    mermaid.initialize({
      startOnLoad: false, securityLevel: 'loose',
      theme: 'base',
      themeVariables: {
        primaryColor: hexToRgba(t.accent, .15),
        primaryBorderColor: t.accent,
        primaryTextColor: resolvedMode === 'dark' ? '#e6e8ee' : '#1f2430',
        lineColor: resolvedMode === 'dark' ? '#9aa1ad' : '#6b7280',
        fontSize: '14px',
        background: 'transparent',
        clusterBkg: 'transparent'
      },
      flowchart: { curve: 'basis', htmlLabels: true },
      securityLevel: 'loose'
    });
  } catch (e) { /* mermaid 尚未加载 */ }
}
function hexToRgba(hex, a) {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}

/* ================= Marked 渲染管线 ================= */
function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function renderMath(src, display) {
  try { return katex.renderToString(src, { displayMode: display, throwOnError: false, output: 'htmlAndMathml' }); }
  catch (e) { return '<span class="math-error">' + esc(src) + '</span>'; }
}

const blockMathExt = {
  name: 'blockMath', level: 'block',
  start(src) { const m = src.match(/^\$\$/m); return m ? m.index : undefined; },
  tokenizer(src) {
    const m = src.match(/^\$\$([\s\S]+?)\$\$/);
    if (m) return { type: 'blockMath', raw: m[0], text: m[1].trim() };
  },
  renderer(t) { return '<div class="math-block">' + renderMath(t.text, true) + '</div>'; }
};
const inlineMathExt = {
  name: 'inlineMath', level: 'inline',
  start(src) { return src.indexOf('$') === 0 ? 0 : undefined; },
  tokenizer(src) {
    const m = src.match(/^\$([^$\n]+?)\$/);
    if (m && m[0].length > 1) return { type: 'inlineMath', raw: m[0], text: m[1].trim() };
  },
  renderer(t) { return renderMath(t.text, false); }
};

marked.setOptions({ gfm: true, breaks: true, headerIds: false, mangle: false });

function renderCode({ text, lang }) {
  const l = (lang || '').trim().toLowerCase();
  if (l === 'mermaid') {
    return '<div class="mermaid-wrap"><pre class="mermaid" data-processed="false">' + esc(text) + '</pre></div>';
  }
  let html;
  if (l && hljs.getLanguage(l)) {
    try { html = hljs.highlight(text, { language: l, ignoreIllegals: true }).value; }
    catch (e) { html = esc(text); }
  } else if (text.length < 60000) {
    try { html = hljs.highlightAuto(text).value; }
    catch (e) { html = esc(text); }
  } else { html = esc(text); }
  return '<pre><code class="hljs language-' + (l ? esc(l) : 'plaintext') + '">' + html + '</code></pre>';
}

marked.use({
  extensions: [blockMathExt, inlineMathExt],
  renderer: { code: renderCode }
});

/* ================= 标签页管理 ================= */
function currentTab() { return state.tabs.find(t => t.id === state.activeId) || null; }

function addTab(title, path, content) {
  const id = 't' + (++state.docSeq);
  const tab = { id, title: title || '未命名', path: path || null, content: content || '', dirty: false,
    selStart: 0, selEnd: 0, scrollTop: 0, previewScroll: 0, lineCount: (content || '').split('\n').length };
  state.tabs.push(tab);
  return tab;
}

function renderTabs() {
  els.tabs.innerHTML = '';
  for (const t of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.id === state.activeId ? ' active' : '');
    el.dataset.id = t.id;
    el.innerHTML =
      '<span class="tab-name">' + esc(t.title) + '</span>' +
      (t.dirty ? '<span class="tab-dirty">•</span>' : '') +
      '<span class="tab-close" title="关闭">×</span>';
    els.tabs.appendChild(el);
  }
}

function activateTab(id) {
  if (state.view === 'wysiwyg') serializeWysiwyg();
  const prev = currentTab();
  if (prev) {
    if (state.view !== 'wysiwyg') prev.content = els.editor.value;
    prev.selStart = els.editor.selectionStart;
    prev.selEnd = els.editor.selectionEnd;
    prev.scrollTop = els.editor.scrollTop;
    prev.previewScroll = els.preview.scrollTop;
  }
  state.activeId = id;
  const tab = currentTab();
  if (!tab) { hideEditor(); return; }
  showEditor();
  if (tab.tooLarge) {
    els.largeScreen.classList.remove('hidden');
    els.largeSize.textContent = (tab.tooLargeSize / 1024 / 1024).toFixed(1) + ' MB · ' + tab.title;
    renderTabs();
    updateStatus();
    updateTitle();
    return;
  }
  els.largeScreen.classList.add('hidden');
  els.editor.value = tab.content;
  els.editor.selectionStart = tab.selStart || 0;
  els.editor.selectionEnd = tab.selEnd || 0;
  els.editor.scrollTop = tab.scrollTop || 0;
  updateGutter(true);
  updateStatus();
  if (state.view === 'wysiwyg') enterWysiwyg();
  else renderPreview();
  renderTabs();
  els.empty.classList.add('hidden');
  updateTitle();
}

async function closeTab(id) {
  const tab = state.tabs.find(t => t.id === id);
  if (!tab) return;
  if (tab.dirty) {
    const yes = await confirmAsync('「' + tab.title + '」有未保存的修改，确定关闭吗？');
    if (!yes) return;
  }
  const idx = state.tabs.findIndex(t => t.id === id);
  state.tabs.splice(idx, 1);
  if (state.activeId === id) {
    const next = state.tabs[Math.max(0, idx - 1)] || state.tabs[0];
    if (next) activateTab(next.id); else { state.activeId = null; hideEditor(); els.empty.classList.remove('hidden'); renderTabs(); updateTitle(); }
  } else {
    renderTabs();
  }
}

function hideEditor() {
  els.editor.value = '';
  els.gutter.textContent = '';
  els.preview.innerHTML = '';
  els.outline.innerHTML = '';
  els.largeScreen.classList.add('hidden');
}
function showEditor() { /* 空实现占位，实际由激活逻辑处理 */ }

/* ---------- 提示与确认 ---------- */
function toast(msg, type) {
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.textContent = msg;
  els.toast.appendChild(el);
  setTimeout(() => { el.classList.add('leaving'); setTimeout(() => el.remove(), 220); }, 2600);
}
function confirmAsync(msg) {
  return new Promise((resolve) => {
    els.confirmText.textContent = msg;
    els.confirmModal.classList.remove('hidden');
    const ok = () => { els.confirmModal.classList.add('hidden'); cleanup(); resolve(true); };
    const cancel = () => { els.confirmModal.classList.add('hidden'); cleanup(); resolve(false); };
    const cleanup = () => {
      els.confirmModal.querySelector('#confirm-ok').removeEventListener('click', ok);
      els.confirmModal.querySelector('#confirm-cancel').removeEventListener('click', cancel);
    };
    els.confirmModal.querySelector('#confirm-ok').addEventListener('click', ok);
    els.confirmModal.querySelector('#confirm-cancel').addEventListener('click', cancel);
  });
}
function updateTitle() {
  const t = currentTab();
  document.title = (t ? (t.dirty ? '• ' : '') + t.title + ' - ' : '') + 'Marktown';
}

/* ================= 编辑器与行号 ================= */
const LINE_HEIGHT_FACTOR = 1.65;
function lineHeight() { return state.theme.editorFontSize * LINE_HEIGHT_FACTOR; }

function updateGutter(force) {
  const tab = currentTab();
  if (!tab) { els.gutter.textContent = ''; return; }
  const lines = tab.content.split('\n').length;
  if (!force && lines === tab.lineCount) return;
  tab.lineCount = lines;
  const buf = [];
  for (let i = 1; i <= lines; i++) buf.push(i);
  els.gutter.textContent = buf.join('\n');
  els.gutter.scrollTop = els.editor.scrollTop;
}

// 同步滚动：行号与编辑区
function syncScroll() {
  els.gutter.scrollTop = els.editor.scrollTop;
}

/* ================= 预览渲染 ================= */
function renderPreview() {
  const tab = currentTab();
  if (!tab || state.view === 'editor') return;
  if (tab.content.length > LARGE_PREVIEW_LIMIT && !tab.forcePreview) {
    els.preview.innerHTML =
      '<div class="large-hint">' +
      '<p>文档较大（' + tab.content.length.toLocaleString() + ' 字符），已暂停自动渲染以保持流畅。</p>' +
      '<button class="btn primary" id="btn-force-preview">仍然渲染预览（可能较慢）</button>' +
      '</div>';
    const btn = els.preview.querySelector('#btn-force-preview');
    if (btn) btn.addEventListener('click', () => { tab.forcePreview = true; renderPreview(); });
    buildOutline();
    return;
  }
  const html = marked.parse(tab.content);
  const prevScroll = els.preview.scrollTop;
  els.preview.innerHTML = html;
  els.preview.scrollTop = prevScroll;
  scheduleMermaid();
  buildOutline();
}

function scheduleRender() {
  clearTimeout(state.renderTimer);
  state.renderTimer = setTimeout(renderPreview, 160);
}
function scheduleMermaid() {
  clearTimeout(state.mermaidTimer);
  state.mermaidTimer = setTimeout(runMermaid, 60);
}
function runMermaid() {
  let nodes = Array.from(els.preview.querySelectorAll('.mermaid'));
  if (!nodes.length) return;
  const tab = currentTab();
  if (tab && tab.content.length > LARGE_PREVIEW_LIMIT && nodes.length > MAX_MERMAID_RENDER) {
    nodes = nodes.slice(0, MAX_MERMAID_RENDER);
  }
  const toRender = [], codes = [];
  for (const n of nodes) {
    const code = n.textContent.trim();
    if (state.mermaidCache[code]) {
      n.innerHTML = state.mermaidCache[code];
      n.classList.add('mermaid-rendered');
    } else {
      toRender.push(n); codes.push(code);
    }
  }
  for (let i = 0; i < toRender.length; i++) {
    const n = toRender[i], code = codes[i];
    const id = 'mmd-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    mermaid.render(id, code).then(({ svg }) => {
      state.mermaidCache[code] = svg;
      n.innerHTML = svg;
      n.classList.add('mermaid-rendered');
    }).catch((e) => {
      n.outerHTML = '<div class="mermaid-err">Mermaid 渲染失败：' + esc((e && e.message) || '语法错误') + '</div>';
    });
  }
}

/* ---------- 大纲 ---------- */
function buildOutline() {
  if (state.view === 'preview') { /* 预览模式下仍可读，但仅在存在预览 DOM 时 */ }
  els.outline.innerHTML = '';
  const heads = els.preview.querySelectorAll('h1,h2,h3,h4,h5,h6');
  if (!heads.length) { els.outline.innerHTML = '<div class="side-title" style="margin:0;font-size:12px">暂无标题</div>'; return; }
  heads.forEach((h, i) => {
    const btn = document.createElement('button');
    btn.className = 'oc lv' + parseInt(h.tagName[1], 10);
    btn.textContent = h.textContent;
    btn.addEventListener('click', () => {
      els.preview.querySelectorAll('h1,h2,h3,h4,h5,h6')[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    els.outline.appendChild(btn);
  });
}

/* ================= 工具栏命令 ================= */
const TOOL_COMMANDS = {
  new: () => newDocument(),
  open: () => openDialog(),
  save: () => saveCurrent(),
  h1: () => wrapHeading(1), h2: () => wrapHeading(2), h3: () => wrapHeading(3),
  bold: () => wrapInline('**', '**'),
  italic: () => wrapInline('*', '*'),
  strike: () => wrapInline('~~', '~~'),
  code: () => wrapInline('`', '`'),
  quote: () => prefixLines('> '),
  ul: () => prefixLines('- '),
  ol: () => prefixLines('1. '),
  task: () => prefixLines('- [ ] '),
  codeblock: () => insertBlock('```\n', '\n```', '代码'),
  link: () => insertLink(false),
  image: () => insertLink(true),
  math: () => wrapInline('$', '$'),
  mathblock: () => insertBlock('$$\n', '\n$$', '公式'),
  mermaid: () => insertBlock('```mermaid\ngraph TD\n  A[开始] --> B[结束]\n```', '', ''),
  table: () => openModal('table'),
  fontplus: () => changeFontSize(1),
  fontminus: () => changeFontSize(-1)
};
function changeFontSize(d) {
  state.theme.editorFontSize = Math.min(24, Math.max(12, state.theme.editorFontSize + d));
  saveSettings(); applyTheme();
  updateGutter(true); syncScroll();
}

function insertAtCursor(before, after, selectOffset) {
  const t = currentTab(); if (!t) return;
  const el = els.editor;
  const s = el.selectionStart, e = el.selectionEnd;
  const val = el.value;
  const sel = val.slice(s, e);
  const ins = before + sel + after;
  el.value = val.slice(0, s) + ins + val.slice(e);
  el.selectionStart = s + before.length + (selectOffset != null ? selectOffset : sel.length);
  el.selectionEnd = el.selectionStart;
  el.focus();
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function wrapInline(b, a) { insertAtCursor(b, a, 0); }
function prefixLines(prefix) {
  const el = els.editor;
  const s = el.selectionStart, e = el.selectionEnd;
  const val = el.value;
  const startLine = val.lastIndexOf('\n', s - 1) + 1;
  let endLine = val.indexOf('\n', e); if (endLine < 0) endLine = val.length;
  const block = val.slice(startLine, endLine);
  const lines = block.split('\n').map(l => prefix + l).join('\n');
  el.value = val.slice(0, startLine) + lines + val.slice(endLine);
  el.selectionStart = startLine; el.selectionEnd = startLine + lines.length;
  el.focus();
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function wrapHeading(level) {
  const el = els.editor;
  const s = el.selectionStart;
  const startLine = el.value.lastIndexOf('\n', s - 1) + 1;
  const endLine = el.value.indexOf('\n', s); 
  const line = el.value.slice(startLine, endLine < 0 ? el.value.length : endLine).replace(/^#{1,6}\s*/, '');
  const head = '#'.repeat(level) + ' ';
  el.value = el.value.slice(0, startLine) + head + line + el.value.slice(endLine < 0 ? el.value.length : endLine);
  el.selectionStart = startLine + head.length; el.selectionEnd = el.selectionStart + line.length;
  el.focus();
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function insertBlock(b, a, hint) {
  const el = els.editor;
  const s = el.selectionStart;
  const prefix = (s > 0 && el.value[s - 1] !== '\n' && el.value[s - 1] !== '') ? '\n' : '';
  const ins = prefix + b + hint + a;
  el.value = el.value.slice(0, s) + ins + el.value.slice(s);
  el.selectionStart = s + prefix.length + b.length;
  el.selectionEnd = el.selectionStart + hint.length;
  el.focus();
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function insertLink(isImage) {
  const el = els.editor;
  const s = el.selectionStart, e = el.selectionEnd;
  const sel = el.value.slice(s, e);
  const text = sel || '链接文字';
  const ins = isImage ? '![' + text + '](https://)' : '[' + text + '](https://)';
  el.value = el.value.slice(0, s) + ins + el.value.slice(e);
  el.selectionStart = s; el.selectionEnd = s + ins.length;
  el.focus();
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/* ================= 文件操作 ================= */
function newDocument() {
  const tab = addTab('未命名', null, '');
  activateTab(tab.id);
}
function dirtyCount() { return state.tabs.filter(t => t.dirty).length; }

async function openDialog() {
  const paths = await window.mt.openDialog();
  if (!paths || !paths.length) return;
  for (const p of paths) await openFile(p);
}
async function openFile(filePath) {
  try {
    const existing = state.tabs.find(t => t.path && t.path.toLowerCase() === filePath.toLowerCase());
    if (existing) { activateTab(existing.id); return; }
    const data = await window.mt.readFile(filePath);
    const name = filePath.split(/[\\/]/).pop();
    const tab = addTab(name, filePath, data.content);
    if (data.size > MAX_EDITOR_SIZE) {
      tab.tooLarge = true;
      tab.tooLargeSize = data.size;
    }
    window.mt.trackOpen(filePath);
    activateTab(tab.id);
    renderRecent();
  } catch (e) {
    toast('打开失败：' + (e && e.message ? e.message : String(e)), 'error');
  }
}
async function saveCurrent() {
  if (state.view === 'wysiwyg') serializeWysiwyg();
  const tab = currentTab();
  if (!tab) return false;
  if (!tab.path) return saveAsCurrent();
  try {
    await window.mt.writeFile(tab.path, tab.content);
    tab.dirty = false;
    renderTabs(); updateTitle(); updateStatus();
    return true;
  } catch (e) { toast('保存失败：' + e.message, 'error'); return false; }
}
async function saveAsCurrent() {
  if (state.view === 'wysiwyg') serializeWysiwyg();
  const tab = currentTab();
  if (!tab) return false;
  const def = (tab.path ? tab.path.split(/[\\/]/).pop() : tab.title) || 'untitled.md';
  const p = await window.mt.saveAsDialog(def);
  if (!p) return false;
  tab.path = p;
  tab.title = p.split(/[\\/]/).pop();
  await window.mt.writeFile(p, tab.content);
  tab.dirty = false;
  window.mt.trackOpen(p);
  renderTabs(); updateTitle(); updateStatus(); renderRecent();
  return true;
}

/* ================= 最近打开 ================= */
async function renderRecent() {
  const recent = await window.mt.getRecent();
  const box = document.getElementById('empty-recent');
  if (!recent.length) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="rl-title">最近打开</div>' +
    recent.slice(0, 6).map(p =>
      '<div class="recent-item" data-path="' + esc(p) + '">' +
      '<span class="r-name">' + esc(p.split(/[\\/]/).pop()) + '</span>' +
      '<span class="r-path">' + esc(p) + '</span></div>'
    ).join('');
  box.querySelectorAll('.recent-item').forEach(el => {
    el.addEventListener('click', () => openFile(el.dataset.path));
  });
}

/* ================= 状态栏 ================= */
function updateStatus() {
  const t = currentTab();
  if (!t) { els.statusPath.textContent = '未命名'; els.statusCursor.textContent = ''; els.statusCount.textContent = ''; return; }
  els.statusPath.textContent = t.path || t.title;
  const pos = els.editor.selectionStart;
  const upto = els.editor.value.slice(0, pos);
  const ln = upto.split('\n').length;
  const col = pos - upto.lastIndexOf('\n');
  els.statusCursor.textContent = 'Ln ' + ln + ', Col ' + col;
  const text = t.content;
  const chars = text.length;
  const lines = t.lineCount || text.split('\n').length;
  if (chars > LARGE_COUNT_LIMIT) {
    els.statusCount.textContent = chars.toLocaleString() + ' 字 · ' + lines.toLocaleString() + ' 行';
  } else {
    const words = (text.match(/[\w\u4e00-\u9fa5]+/g) || []).length;
    els.statusCount.textContent = chars.toLocaleString() + ' 字 · ' + words.toLocaleString() + ' 词 · ' + lines.toLocaleString() + ' 行';
  }
}

/* ================= 查找与替换 ================= */
function doFind(next) {
  const term = els.findInput.value;
  if (!term) return;
  const t = currentTab(); if (!t) return;
  if (state.find.lastQuery !== term) {
    state.find.lastQuery = term;
    const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    state.find.matches = [];
    let m; while ((m = re.exec(t.content)) !== null) state.find.matches.push(m.index);
    state.find.index = -1;
  }
  if (!state.find.matches.length) { els.findCount.textContent = '0 项'; return; }
  const dir = next ? 1 : -1;
  const start = els.editor.selectionStart;
  let idx = state.find.index;
  // 定位下一个相对当前位置的匹配
  for (let k = 0; k < state.find.matches.length; k++) {
    const mi = state.find.matches[k];
    if (next ? (mi > start) : (mi < start)) { idx = k; break; }
  }
  if (idx < 0) idx = next ? 0 : state.find.matches.length - 1;
  state.find.index = idx;
  const mi = state.find.matches[idx];
  els.editor.focus();
  els.editor.setSelectionRange(mi, mi + term.length);
  scrollToOffset(mi);
  els.findCount.textContent = (idx + 1) + ' / ' + state.find.matches.length;
}
function scrollToOffset(offset) {
  const before = els.editor.value.slice(0, offset);
  const line = before.split('\n').length;
  els.editor.scrollTop = Math.max(0, (line - 3) * lineHeight());
}
function replaceOne() {
  const t = currentTab(); if (!t) return;
  const term = els.findInput.value, rep = els.replaceInput.value;
  if (!term) return;
  doFind(true);
  const s = els.editor.selectionStart;
  if (els.editor.value.slice(s, s + term.length).toLowerCase() === term.toLowerCase()) {
    els.editor.value = els.editor.value.slice(0, s) + rep + els.editor.value.slice(s + term.length);
    els.editor.selectionStart = s + rep.length; els.editor.selectionEnd = s + rep.length;
    t.content = els.editor.value;
    state.find.lastQuery = ''; // 重新统计
    els.editor.dispatchEvent(new Event('input', { bubbles: true }));
  }
}
function replaceAll() {
  const t = currentTab(); if (!t) return;
  const term = els.findInput.value, rep = els.replaceInput.value;
  if (!term) return;
  const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const before = t.content;
  const after = before.replace(re, rep);
  if (before !== after) {
    t.content = after;
    els.editor.value = after;
    state.find.lastQuery = '';
    els.editor.dispatchEvent(new Event('input', { bubbles: true }));
    updateStatus();
    doFind(true);
  }
}

/* ================= 所见即所得（WYSIWYG） ================= */
const mw = new marked.Marked({ gfm: true, breaks: true, headerIds: false, mangle: false });
const mwEsc = (s) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

const wysiwygBlockMath = {
  name: 'wbm', level: 'block',
  start(src) { const m = src.match(/^\$\$/m); return m ? m.index : undefined; },
  tokenizer(src) { const m = src.match(/^\$\$([\s\S]+?)\$\$/); if (m) return { type: 'wbm', raw: m[0], text: m[1].trim() }; },
  renderer(t) { return '<div class="mw-atomic mw-math-block" data-kind="mathblock" data-src="' + mwEsc(t.text) + '">' + renderMath(t.text, true) + '</div>'; }
};
const wysiwygInlineMath = {
  name: 'wim', level: 'inline',
  start(src) { return src.indexOf('$'); },
  tokenizer(src) { const m = src.match(/^\$([^$\n]+?)\$/); if (m && m[0].length > 1) return { type: 'wim', raw: m[0], text: m[1].trim() }; },
  renderer(t) { return '<span class="mw-atomic" data-kind="math" data-src="' + mwEsc(t.text) + '">' + renderMath(t.text, false) + '</span>'; }
};
function wysiwygCode({ text, lang }) {
  const l = (lang || '').trim().toLowerCase();
  if (l === 'mermaid') {
    return '<div class="mw-atomic mw-mermaid-block" data-kind="mermaid" data-src="' + mwEsc(text) + '"><span class="mw-atomic-badge">mermaid</span></div>';
  }
  return '<pre class="mw-code" data-lang="' + mwEsc(lang || '') + '">' +
    (lang ? '<span class="mw-lang-tag" contenteditable="false">' + mwEsc(lang) + '</span>' : '') +
    '<code>' + mwEsc(text) + '</code></pre>';
}
mw.use({ extensions: [wysiwygBlockMath, wysiwygInlineMath], renderer: { code: wysiwygCode } });

function renderWysiwygMermaid() {
  const nodes = els.wysiwyg.querySelectorAll('.mw-mermaid-block');
  const badge = '<span class="mw-atomic-badge">mermaid</span>';
  nodes.forEach(n => {
    const code = (n.dataset.src || '').trim();
    if (state.mermaidCache[code]) { n.innerHTML = state.mermaidCache[code] + badge; return; }
    mermaid.render('mmd-' + Math.random().toString(36).slice(2) + Date.now().toString(36), code)
      .then(({ svg }) => { state.mermaidCache[code] = svg; n.innerHTML = svg + badge; })
      .catch(() => { n.innerHTML = '<span class="mermaid-err">Mermaid 渲染失败，双击编辑源码</span>' + badge; });
  });
}
function enterWysiwyg() {
  const tab = currentTab();
  if (!tab) return;
  els.wysiwyg.innerHTML = mw.parse(tab.content);
  renderWysiwygMermaid();
  els.wysiwyg.scrollTop = tab.previewScroll || 0;
}
function atomicToSrc(el) {
  const kind = el.dataset.kind, src = el.dataset.src || '';
  if (kind === 'mathblock') return '$$\n' + src + '\n$$';
  if (kind === 'math') return '$' + src + '$';
  if (kind === 'mermaid') return '```mermaid\n' + src + '\n```';
  return src;
}
function inlineElementToMarkdown(el) {
  const cls = el.classList;
  if (cls && cls.contains('mw-atomic')) return atomicToSrc(el);
  const tag = el.tagName;
  switch (tag) {
    case 'STRONG': case 'B': return '**' + inlineToMarkdown(el) + '**';
    case 'EM': case 'I': return '*' + inlineToMarkdown(el) + '*';
    case 'DEL': case 'S': case 'STRIKE': return '~~' + inlineToMarkdown(el) + '~~';
    case 'CODE': return '`' + el.textContent + '`';
    case 'A': return '[' + inlineToMarkdown(el) + '](' + (el.getAttribute('href') || '') + ')';
    case 'IMG': return '![' + (el.getAttribute('alt') || '') + '](' + (el.getAttribute('src') || '') + ')';
    case 'BR': return '\n';
    case 'SUP': case 'SUB': case 'SPAN': return inlineToMarkdown(el);
    default: return el.textContent;
  }
}
function inlineToMarkdown(node) {
  let out = '';
  for (const child of node.childNodes) {
    if (child.nodeType === 3) { out += child.textContent; continue; }
    out += inlineElementToMarkdown(child);
  }
  return out;
}
function listToMarkdown(ul, indent) {
  let out = '';
  const ordered = ul.tagName === 'OL';
  let i = 1;
  for (const li of ul.children) {
    if (li.tagName !== 'LI') continue;
    const pad = '  '.repeat(indent);
    const marker = ordered ? (i++) + '. ' : '- ';
    let inner = '';
    for (const ch of li.childNodes) {
      if (ch.nodeType === 3) { inner += ch.textContent.trim(); }
      else if (ch.tagName === 'UL' || ch.tagName === 'OL') { inner += '\n' + listToMarkdown(ch, indent + 1); }
      else if (ch.tagName === 'INPUT') { inner += (ch.checked ? '[x] ' : '[ ] '); }
      else if (ch.classList && ch.classList.contains('mw-atomic')) { inner += atomicToSrc(ch); }
      else { inner += inlineElementToMarkdown(ch); }
    }
    out += pad + marker + inner + '\n';
  }
  return out.replace(/\n+$/, '');
}
function tableToMarkdown(table) {
  const rows = [];
  const trs = table.querySelectorAll('tr');
  const headerCells = table.querySelectorAll('th');
  trs.forEach(tr => {
    const cells = [];
    tr.querySelectorAll('th,td').forEach(cc => cells.push(inlineToMarkdown(cc).replace(/\n/g, ' ')));
    rows.push(cells);
  });
  if (!rows.length) return '';
  const cols = Math.max(...rows.map(r => r.length));
  const alignOf = (el) => {
    if (!el) return '---';
    const a = (el.getAttribute('align') || '').toLowerCase();
    const st = el.getAttribute('style') || '';
    if (a === 'center' || st.includes('text-align:center')) return ':---:';
    if (a === 'right' || st.includes('text-align:right')) return '---:';
    return '---';
  };
  const header = rows[0];
  const sep = [];
  for (let i = 0; i < cols; i++) sep.push(alignOf(headerCells[i]));
  const lines = ['| ' + header.join(' | ') + ' |', '| ' + sep.join(' | ') + ' |'];
  rows.slice(1).forEach(r => { const cells = []; for (let i = 0; i < cols; i++) cells.push(r[i] || ''); lines.push('| ' + cells.join(' | ') + ' |'); });
  return lines.join('\n');
}

function domToMarkdown(root = els.wysiwyg) {
  const parts = [];
  for (const child of root.childNodes) {
    if (child.nodeType === 3) { const t = child.textContent; if (t.trim()) parts.push(t); continue; }
    const cls = child.classList;
    if (cls && cls.contains('mw-atomic')) { parts.push(atomicToSrc(child)); continue; }
    const tag = child.tagName;
    switch (tag) {
      case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6':
        parts.push('#'.repeat(+tag[1]) + ' ' + inlineToMarkdown(child)); break;
      case 'P': { const t = inlineToMarkdown(child).trim(); if (t) parts.push(t); break; }
      case 'BLOCKQUOTE': {
        const inner = domToMarkdown(child);
        parts.push(inner.split('\n').map(l => (l ? '> ' + l : '>')).join('\n')); break;
      }
      case 'UL': case 'OL': parts.push(listToMarkdown(child, 0)); break;
      case 'PRE': parts.push('```' + (child.dataset.lang || '') + '\n' + child.querySelector('code').textContent + '\n```'); break;
      case 'TABLE': parts.push(tableToMarkdown(child)); break;
      case 'HR': parts.push('---'); break;
      case 'DIV': { const t = domToMarkdown(child); if (t) parts.push(t); break; }
      default: { const t = inlineToMarkdown(child).trim(); if (t) parts.push(t); }
    }
  }
  return parts.join('\n\n');
}
function serializeWysiwyg() {
  const tab = currentTab();
  if (!tab || state.view !== 'wysiwyg') return;
  const md = domToMarkdown();
  if (md !== tab.content) {
    tab.content = md;
    tab.dirty = true;
    tab.lineCount = md.split('\n').length;
    updateStatus(); renderTabs(); updateTitle();
  }
}
function openAtomicEditor(el) {
  state.atomicTarget = el;
  els.atomicInput.value = el.dataset.src || '';
  els.atomicInput.rows = (el.dataset.kind === 'mermaid' || el.dataset.kind === 'mathblock') ? 6 : 2;
  openModal('atomic');
  els.atomicInput.focus();
}
function saveAtomic() {
  const el = state.atomicTarget;
  if (!el) return;
  const kind = el.dataset.kind;
  const src = els.atomicInput.value.trim();
  el.dataset.src = src;
  const badge = '<span class="mw-atomic-badge">mermaid</span>';
  if (kind === 'mathblock') el.innerHTML = renderMath(src, true);
  else if (kind === 'math') el.innerHTML = renderMath(src, false);
  else if (kind === 'mermaid') {
    if (state.mermaidCache[src]) el.innerHTML = state.mermaidCache[src] + badge;
    else { el.innerHTML = badge; mermaid.render('mmd-' + Math.random().toString(36).slice(2), src).then(({ svg }) => { state.mermaidCache[src] = svg; el.innerHTML = svg + badge; }).catch(() => { el.innerHTML = '<span class="mermaid-err">渲染失败</span>' + badge; }); }
  }
  closeModal('atomic');
  state.atomicTarget = null;
  serializeWysiwyg();
}
// WYSIWYG 事件
els.wysiwyg.addEventListener('input', () => { clearTimeout(state.wysiwygTimer); state.wysiwygTimer = setTimeout(serializeWysiwyg, 400); });
els.wysiwyg.addEventListener('blur', serializeWysiwyg);
els.wysiwyg.addEventListener('dblclick', (e) => { const el = e.target.closest('.mw-atomic'); if (el) openAtomicEditor(el); });
$('#atomic-ok').addEventListener('click', saveAtomic);
$('#atomic-cancel').addEventListener('click', () => { closeModal('atomic'); state.atomicTarget = null; });



/* ================= 视图切换 ================= */
function setView(v) {
  if (state.view === 'wysiwyg' && v !== 'wysiwyg') {
    serializeWysiwyg();
    const tab = currentTab();
    if (tab) { els.editor.value = tab.content; updateGutter(true); }
  }
  state.view = v;
  document.body.classList.remove('view-editor', 'view-preview', 'view-wysiwyg');
  if (v === 'editor') document.body.classList.add('view-editor');
  if (v === 'preview') document.body.classList.add('view-preview');
  if (v === 'wysiwyg') document.body.classList.add('view-wysiwyg');
  document.querySelectorAll('#view-switch .vs').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  if (v === 'preview') { els.preview.classList.add('only'); } else { els.preview.classList.remove('only'); }
  if (v === 'wysiwyg') { enterWysiwyg(); }
  else if (v !== 'editor') { renderPreview(); }
}

/* ================= 弹窗 ================= */
function openModal(name) { $('#modal-' + name).classList.remove('hidden'); }
function closeModal(name) { $('#modal-' + name).classList.add('hidden'); }
document.querySelectorAll('.modal-close').forEach(b => b.addEventListener('click', () => closeModal(b.dataset.close)));
document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', (e) => { if (e.target === m) m.classList.add('hidden'); }));

/* ================= 主题设置 UI ================= */
function renderThemeUI() {
  document.querySelectorAll('#theme-mode button').forEach(b => b.classList.toggle('active', b.dataset.mode === state.theme.mode));
  const row = document.getElementById('accent-row');
  row.innerHTML = '';
  ACCENTS.forEach(c => {
    const sw = document.createElement('div');
    sw.className = 'accent-swatch' + (state.theme.accent === c ? ' active' : '');
    sw.style.background = c;
    sw.addEventListener('click', () => { state.theme.accent = c; saveSettings(); applyTheme(); renderThemeUI(); });
    row.appendChild(sw);
  });
  document.getElementById('ui-scale').value = state.theme.scale;
  document.getElementById('ui-scale-val').textContent = state.theme.scale + '%';
  document.getElementById('editor-font-size').value = state.theme.editorFontSize;
  document.getElementById('editor-font-size-val').textContent = state.theme.editorFontSize;
  document.getElementById('content-width').value = state.theme.contentWidth;
  document.getElementById('content-width-val').textContent = state.theme.contentWidth;
  document.querySelectorAll('#code-theme button').forEach(b => b.classList.toggle('active', b.dataset.code === state.theme.codeTheme));
}

/* ================= 设置持久化 ================= */
function loadSettings() {
  try {
    const raw = localStorage.getItem('marktown.settings');
    if (raw) Object.assign(state.theme, JSON.parse(raw));
  } catch (e) {}
}
function saveSettings() {
  try { localStorage.setItem('marktown.settings', JSON.stringify(state.theme)); } catch (e) {}
}

/* ================= 事件绑定 ================= */
function bindEvents() {
  // 标签栏
  els.tabs.addEventListener('click', (e) => {
    const tabEl = e.target.closest('.tab');
    if (!tabEl) return;
    if (e.target.classList.contains('tab-close')) { closeTab(tabEl.dataset.id); return; }
    activateTab(tabEl.dataset.id);
  });
  document.getElementById('btn-new-tab').addEventListener('click', () => newDocument());

  // 工具栏
  document.querySelectorAll('.tool-btn[data-cmd]').forEach(b => {
    b.addEventListener('click', () => {
      const fn = TOOL_COMMANDS[b.dataset.cmd];
      if (fn) fn();
    });
  });

  // 视图切换
  document.querySelectorAll('#view-switch .vs').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

  // 大纲
  document.getElementById('btn-outline').addEventListener('click', () => {
    state.outlineOpen = !state.outlineOpen;
    els.sidebar.classList.toggle('hidden', !state.outlineOpen);
  });

  // 查找
  document.getElementById('btn-find').addEventListener('click', toggleFind);
  document.getElementById('find-close').addEventListener('click', () => els.findbar.classList.add('hidden'));
  document.getElementById('find-next').addEventListener('click', () => doFind(true));
  document.getElementById('find-prev').addEventListener('click', () => doFind(false));
  document.getElementById('replace-one').addEventListener('click', replaceOne);
  document.getElementById('replace-all').addEventListener('click', replaceAll);
  document.getElementById('find-all').addEventListener('click', () => { state.find.lastQuery=''; doFind(true); });
  els.findInput.addEventListener('input', () => { state.find.lastQuery=''; doFind(true); });
  els.findInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doFind(e.shiftKey ? false : true); } });
  els.replaceInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); replaceOne(); } });

  // 主题
  document.getElementById('btn-theme').addEventListener('click', () => { renderThemeUI(); openModal('theme'); });
  document.querySelectorAll('#theme-mode button').forEach(b => b.addEventListener('click', () => {
    state.theme.mode = b.dataset.mode; saveSettings(); applyTheme(); renderThemeUI();
  }));
  document.querySelectorAll('#code-theme button').forEach(b => b.addEventListener('click', () => {
    state.theme.codeTheme = b.dataset.code; saveSettings(); applyTheme(); renderThemeUI();
  }));
  document.getElementById('ui-scale').addEventListener('input', (e) => { state.theme.scale = +e.target.value; document.getElementById('ui-scale-val').textContent = state.theme.scale + '%'; saveSettings(); applyTheme(); });
  document.getElementById('editor-font-size').addEventListener('input', (e) => { state.theme.editorFontSize = +e.target.value; document.getElementById('editor-font-size-val').textContent = state.theme.editorFontSize; saveSettings(); applyTheme(); updateGutter(true); syncScroll(); });
  document.getElementById('content-width').addEventListener('input', (e) => { state.theme.contentWidth = +e.target.value; document.getElementById('content-width-val').textContent = state.theme.contentWidth; saveSettings(); applyTheme(); });

  // 表格弹窗
  document.getElementById('table-insert').addEventListener('click', insertTable);

  // 编辑器输入
  els.editor.addEventListener('input', () => {
    const t = currentTab(); if (!t) return;
    t.content = els.editor.value;
    t.dirty = true;
    updateStatus();
    renderTabs();
    updateTitle();
    scheduleRender();
    scheduleGutter();
  });
  els.editor.addEventListener('scroll', syncScroll);
  els.editor.addEventListener('keyup', updateStatus);
  els.editor.addEventListener('click', updateStatus);
  els.editor.addEventListener('selectionchange', () => { if (document.activeElement === els.editor) updateStatus(); });

  // 编辑器快捷键
  els.editor.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key === 's') { e.preventDefault(); saveCurrent(); }
    else if (ctrl && e.key === 'o') { e.preventDefault(); openDialog(); }
    else if (ctrl && e.key === 'n') { e.preventDefault(); newDocument(); }
    else if (ctrl && e.key === 'b') { e.preventDefault(); wrapInline('**','**'); }
    else if (ctrl && e.key === 'i') { e.preventDefault(); wrapInline('*','*'); }
    else if (ctrl && e.key === 'f') { e.preventDefault(); toggleFind(); }
    else if (ctrl && e.key === 'Tab') { e.preventDefault(); cycleTab(e.shiftKey ? -1 : 1); }
  });

  // 空状态按钮
  document.getElementById('empty-open').addEventListener('click', openDialog);
  document.getElementById('empty-new').addEventListener('click', newDocument);

  // 超大文件操作
  document.getElementById('large-open-raw').addEventListener('click', () => {
    const tab = currentTab();
    if (!tab) return;
    tab.tooLarge = false;
    els.largeScreen.classList.add('hidden');
    els.editor.value = tab.content;
    updateGutter(true);
    updateStatus();
    renderPreview();
  });
  document.getElementById('large-close').addEventListener('click', () => closeTab(state.activeId));

  // 拖拽
  document.addEventListener('dragover', (e) => { e.preventDefault(); });
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files || []);
    const paths = files.map(f => { try { return window.mt.getPathForFile(f); } catch (err) { return null; } }).filter(Boolean);
    if (paths.length) paths.forEach(p => openFile(p));
  });

  // 预览链接
  els.preview.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a) {
      const href = a.getAttribute('href') || '';
      if (/^https?:/i.test(href)) { e.preventDefault(); window.mt.openExternal(href); }
      else if (href && !href.startsWith('#') && href !== 'javascript:void(0)') {
        e.preventDefault();
        // 相对/本地链接尝试用默认打开方式
        window.mt.openExternal(href);
      }
    }
  });

  // 分隔条拖拽
  const resizer = document.getElementById('resizer');
  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    resizer.classList.add('dragging');
    const move = (ev) => {
      const rect = document.getElementById('main').getBoundingClientRect();
      const x = ev.clientX - rect.left;
      const pct = Math.max(15, Math.min(85, (x / rect.width) * 100));
      els.editor.parentElement.style.flex = pct + '%';
      els.preview.parentElement.style.flex = (100 - pct) + '%';
    };
    const up = () => { resizer.classList.remove('dragging'); document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });

  // 菜单消息
  window.mt.onMenu((name) => {
    if (name === 'new') newDocument();
    else if (name === 'open') openDialog();
    else if (name === 'save') saveCurrent();
    else if (name === 'saveAs') saveAsCurrent();
    else if (name === 'closeTab') closeTab(state.activeId);
    else if (name === 'find') toggleFind();
    else if (name === 'toggleSidebar') { state.outlineOpen = !state.outlineOpen; els.sidebar.classList.toggle('hidden', !state.outlineOpen); }
    else if (name === 'togglePreview') setView(state.view === 'preview' ? 'split' : 'preview');
  });
  window.mt.onOpenFiles((files) => { (files || []).forEach(f => openFile(f)); });

  // 系统主题变化
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
}

function toggleFind() {
  els.findbar.classList.toggle('hidden');
  if (!els.findbar.classList.contains('hidden')) { els.findInput.focus(); els.findInput.select(); }
}
function cycleTab(dir) {
  if (state.tabs.length < 2) return;
  const idx = state.tabs.findIndex(t => t.id === state.activeId);
  const next = (idx + dir + state.tabs.length) % state.tabs.length;
  activateTab(state.tabs[next].id);
}
function scheduleGutter() {
  clearTimeout(state.gutterTimer);
  state.gutterTimer = setTimeout(() => updateGutter(true), 120);
}
function insertTable() {
  const cols = +document.getElementById('table-cols').value || 3;
  const rows = +document.getElementById('table-rows').value || 3;
  const align = document.querySelector('#table-align button.active').dataset.align;
  const alignChar = align === 'center' ? ':---:' : align === 'right' ? '---:' : '---';
  const header = '| ' + Array.from({length: cols}, (_, i) => '列' + (i + 1)).join(' | ') + ' |';
  const sep = '| ' + Array.from({length: cols}, () => alignChar).join(' | ') + ' |';
  const body = Array.from({length: Math.max(0, rows - 1)}, () => '| ' + Array.from({length: cols}, () => ' ').join(' | ') + ' |').join('\n');
  const table = header + '\n' + sep + (body ? '\n' + body : '');
  closeModal('table');
  insertAtCursor(table + '\n\n', '', 0);
}
document.querySelectorAll('#table-align button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('#table-align button').forEach(x => x.classList.remove('active'));
  b.classList.add('active');
}));

/* ================= 初始化 ================= */
function init() {
  loadSettings();
  applyTheme();
  bindEvents();
  setView('split');
  renderTabs();
  renderRecent();
  els.empty.classList.remove('hidden');
  els.sidebar.classList.add('hidden');
  state.outlineOpen = false;
  updateTitle();
}
init();









