// 生成用于性能测试的大 Markdown 文件
'use strict';
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, 'big.md');
const lines = [];
lines.push('# 性能测试大文档');
lines.push('');
lines.push('本文档用于测试 Marktown 打开大文件与实时渲染的性能。');
lines.push('');
const words = 'Marktown 是一个高性能的 Markdown 编辑器，支持多标签、实时预览、Mermaid 图表、LaTeX 公式、代码高亮、表格与主题设置。';
for (let i = 1; i <= 100000; i++) {
  lines.push('## 章节 ' + i);
  lines.push('');
  lines.push(words + ' 这是第 ' + i + ' 段文字内容，包含 **加粗** 与 *斜体*，以及 `行内代码`。');
  lines.push('');
  lines.push('- 列表项一：' + words.slice(0, 20));
  lines.push('- 列表项二：' + words.slice(0, 30));
  lines.push('');
  lines.push('> 引用内容：' + words.slice(0, 40));
  lines.push('');
  lines.push('```js');
  lines.push('function greet(name) {');
  lines.push('  // 示例代码');
  lines.push('  console.log("Hello, " + name);');
  lines.push('}');
  lines.push('```');
  lines.push('');
  if (i % 500 === 0) {
    lines.push('| 列A | 列B | 列C |');
    lines.push('| --- | --- | --- |');
    lines.push('| 1 | 2 | 3 |');
    lines.push('');
  }
  if (i % 800 === 0) {
    lines.push('```mermaid');
    lines.push('graph TD');
    lines.push('  A[开始] --> B{判断}');
    lines.push('  B -->|是| C[结果]');
    lines.push('  B -->|否| D[其他]');
    lines.push('```');
    lines.push('');
  }
}
fs.writeFileSync(out, lines.join('\n'), 'utf8');
const mb = (fs.statSync(out).size / 1024 / 1024).toFixed(1);
console.log('生成完成: ' + out + '  (' + mb + ' MB, ' + 100000 + ' 行)');
