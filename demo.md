# Marktown 编辑器

> 高性能 Markdown 编辑器 · 多标签 · 实时预览

Marktown 是一款参考 **Marktext** 体验、但性能更强的 Markdown 桌面编辑器。它无需导入库或 Vault，直接打开本地 `.md` 文件即可编辑与实时预览。

## 功能一览

- 多标签页，支持 `Ctrl+Tab` 切换
- Typora / Marktext 式分栏实时渲染
- 主题设置：浅色 / 深色 / 跟随系统，可自定义强调色
- 代码高亮、Mermaid 图表、LaTeX 公式、表格编辑

## 代码高亮

```python
def fibonacci(n: int) -> list[int]:
    """返回前 n 个斐波那契数"""
    seq = [0, 1]
    while len(seq) < n:
        seq.append(seq[-1] + seq[-2])
    return seq[:n]

print(fibonacci(10))
```

```javascript
// 事件委托示例
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (btn) console.log(btn.dataset.action);
});
```

## 数学公式

行内公式：`$E = mc^2$` 与 `$\int_0^\infty e^{-x^2}dx = \frac{\sqrt{\pi}}{2}$`。

公式块：

$$
\nabla \cdot \mathbf{E} = \frac{\rho}{\varepsilon_0}
\qquad
\oint_{\partial V} \mathbf{E} \cdot d\mathbf{A} = \frac{Q_{\text{enc}}}{\varepsilon_0}
$$

## Mermaid 图表

```mermaid
flowchart TD
    A[开始] --> B{是否有效?}
    B -->|是| C[处理]
    B -->|否| D[丢弃]
    C --> E[完成]
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant S as 服务端
    U->>S: 发送请求
    S-->>U: 返回响应
```

## 表格

| 功能 | 状态 | 说明 |
| :--- | :---: | ---: |
| 多标签 | ✅ | 同时编辑多文档 |
| 实时预览 | ✅ | 输入即时更新 |
| Mermaid | ✅ | 流程图 / 时序图 |
| LaTeX | ✅ | 基于 KaTeX |
| 主题 | ✅ | 深浅 + 强调色 |

## 引用与列表

> 简洁即力量。-- Marktown

1. 打开文件
2. 开始编辑
3. 实时看到预览

- [x] 已完成：多标签
- [ ] 待办：导出 PDF

---

感谢使用 Marktown。
