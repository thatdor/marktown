# Marktown

一个高性能的 Markdown 桌面编辑器（基于 Electron），参考 Marktext 的体验，但在大文件打开与实时渲染上做了针对性优化。

## 特性

- **多标签页**：同时编辑多个文档，支持 Ctrl+Tab 切换、关闭、脏标记。
- **实时预览**：Typora / Marktext 式分栏实时渲染，随输入即时更新（带防抖，兼顾大文件性能）。
- **直接打开文件**：无需导入库 / Vault，通过「打开」对话框、拖拽、或命令行 `electron . file.md` 直接编辑本地 `.md` 文件。
- **代码高亮**：内置 highlight.js，支持 50+ 常见语言，可切换浅色 / 深色配色。
- **Mermaid 预览**：` ```mermaid ` 围栏代码块实时渲染为流程图等。
- **LaTeX 公式**：`$...$` 行内公式与 `$$...$$` 公式块，基于 KaTeX 渲染。
- **表格**：工具栏一键插入 Markdown 表格（可设行列与对齐）。
- **主题设置**：浅色 / 深色 / 跟随系统，10 种强调色，界面缩放、编辑器字号、内容宽度可调。
- **查找与替换**：Ctrl+F。
- **大纲**：根据标题生成可点击的文档大纲。

## 运行

```bash
# 全局已安装 Electron 时
electron .

# 或
npm start
```

打开指定文件：

```bash
electron . path/to/file.md
```

## 所见即所得（WYSIWYG）

工具栏最左侧的视图切换提供第 4 种模式「所见即所得」（&#9998;）。在此模式下，你直接在**渲染后的文档**上编辑（Typora 式）：标题、加粗、斜体、代码、列表、表格都可原地编辑；Mermaid 图表与 LaTeX 公式以「原子块」呈现，**双击**会弹出源码编辑器，改完即时更新。

- 切换离开 WYSIWYG 或保存时，会自动把编辑后的 DOM 还原为 Markdown 源码，内容不丢失（表格对齐、任务列表 `[x]`、行内代码均能保留）。
- 视图切换：分栏 / 所见即所得 / 仅编辑 / 仅预览。

## 目录结构

```
main.js             Electron 主进程（文件读写、对话框、拖拽路径、菜单）
preload.js          通过 contextBridge 暴露安全 API
src/index.html      界面结构
src/styles.css      样式与主题
src/app.js          渲染逻辑（多标签、实时预览、工具栏、查找、主题）
src/vendor/         本地化的第三方渲染库（marked / katex / mermaid / highlight.js）
test/gen-big.js     生成 10 万行的大文件用于性能测试
```

## 性能

- 编辑区使用原生 `textarea` 与单文本节点行号，避免逐行创建 DOM。
- 预览渲染使用 `marked`（快速解析）并做 160ms 防抖；Mermaid 单独延迟渲染。
- 打开 10 万行文件（约数 MB）通常在数秒内完成。

所有第三方库均已本地化到 `src/vendor/`，应用可离线运行。


## 性能实测（本机 Electron 43 / Windows）

| 文件 | 内容 | 打开（含编辑器载入） | 含预览渲染 |
| --- | --- | --- | --- |
| 100KB（约 330 个标题） | sample-100kb.md | ~0.24s | ~1.5s |
| 606KB（1400 个标题 + Mermaid） | medium.md | ~1.9s | ~3.2s |

- 满足「打开 100KB 文件在 3~5s 内」的要求。
- 编辑区使用原生 textarea + 单文本节点行号，预览用 marked 解析并做 160ms 防抖，Mermaid 单独延迟渲染且按内容缓存。
- 超过 10MB 的文件会提示「文件过大」，默认以仅查看方式打开，避免超大文件卡死；可按需选择仍以纯文本打开。

## 测试

```bash
node test/gen-big.js          # 生成 10 万行压力测试文件
electron test/smoke3.js --file test/sample-100kb.md   # 性能/渲染冒烟测试
```
