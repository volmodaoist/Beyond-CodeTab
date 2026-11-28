# 从一个标签块读懂 Beyond-CodeTab

在测试笔记里放入下面的内容，切到实时预览或阅读视图。你会看到两页：第一页显示 Python，第二页显示普通 Markdown。切页不写文件；点击代码，把 `hello` 改成 `hi`，按 `Cmd/Ctrl + Enter`，再看笔记源码。这两次操作走的是不同路径。

`````markdown
````tab
tab: Python
```python
print("hello")
```

tab: 说明
这段文字可以包含 [[内部链接]]。
````
`````

## 从源码运行这个例子

需要 Node.js 20 或更高版本。在仓库根目录执行：

```bash
npm ci
make install vault="/绝对路径/测试笔记库"
```

在测试库的第三方插件设置中启用 **Beyond-CodeTab**；已启用时，保存当前编辑，然后关闭再启用。Obsidian 加载的是 `.obsidian/plugins/obsidian-code-tab/` 下的 `main.js`、`manifest.json` 和 `styles.css`，不是 `src/`。`npm run dev` 只监听并更新 `dist/`，不会重新安装或加载插件。

## 从块体到两页预览

1. [main.ts](../../src/main.ts) 注册 `tab` 代码块处理器。Obsidian 传入容器、来源上下文和**不含外层四反引号**的块体；内层 Python 围栏仍在。
2. [syntax.ts](../../src/core/tabs/syntax.ts) 用围栏外的 `tab:` 声明划分标签。标题可以重名，可选 `^id` 才是稳定引用；即使 Python 代码里有一行以 `tab:` 开头，也不会多出一页。
3. [tabGroup.ts](../../src/components/MultiTab/tabGroup.ts) 创建按钮和面板，[tabPreview.ts](../../src/components/MultiTab/tabPreview.ts) 把正文交给 `MarkdownRenderer.render()`。渲染相对链接时使用块的 `sourcePath`，而不是当前激活的笔记。

切页只改变选中索引、焦点和面板可见性。插件会在内存里记住选择，方便 Obsidian 重建该块后恢复；不把“正在看第几页”写入 Markdown。生成标签引用是另一项显式操作，见[宿主渲染与引用](../host-rendering.md#标签引用)。

## 从草稿到一次保存

点击正文后，[TabEditor](../../src/components/MultiTab/tabEditor.ts) 才创建临时编辑器。代码围栏保留在编辑副本中，界面只显示可编辑正文。例如起止围栏相邻的空 Python 块仍然是 Python；供光标停留的空行只加到副本，打开后原样保存不会改动笔记。`Esc` 取消草稿；如果补全候选已展开，第一次 `Esc` 先收起候选。

保存时，[TabSession](../../src/components/MultiTab/tabSession.ts) 使用[标签操作](../../src/core/tabs/operations.ts)计算新块体，然后交给拥有数据的一方：

- **普通笔记：** [tabBlocks.ts](../../src/workspace/tabBlocks.ts) 用原文坐标定位目标，匹配编辑前的块体；有多个相同块时选离原行号最近的一个。[notePersistence.ts](../../src/workspace/notePersistence.ts) 在 Vault 读改写时执行匹配。块已被别处修改就拒绝写入；即使文件混用 LF 和 CRLF，也不应改动目标块外的字符。
- **第三方插件中的标签组：** `onChange(expected, next)` 交给宿主管理保存和撤销。反方向的 `handle.update()` 表示宿主已经接受变化，只更新显示，不再次保存。参数与错误处理见 [OpenAPI 使用说明](../../src/openapi/api-doc.md)。

保存成功，会话才一起更新 `source`、`tabs`、`activeIndex` 和 `revision`。写入失败保留草稿；写入成功后预览失败，则应重试预览，不要再写一次。

## 改哪一层，跑哪项检查

| 你想改什么 | 从哪里开始 | 最直接的验证 |
| --- | --- | --- |
| 分页、围栏或标签操作 | [标签语法](../../src/core/tabs/syntax.ts)、[围栏坐标](../../src/core/markdown/fences.ts)、[会话](../../src/components/MultiTab/tabSession.ts) | `npm test`，不需要 Obsidian |
| 标签按钮、拖动或面板布局 | [MultiTab](../../src/components/MultiTab/tabGroup.ts)；组件样式与实现在同一目录 | 在真实宿主中切页、拖动、删除当前页；表格高度问题用逐帧回归 |
| 代码着色、补全或围栏保护 | [CodeBlockEditor](../../src/components/CodeBlockEditor/index.ts)；词表与规则在[独立补全模块](../../src/core/completion/README.md) | 既检查候选内容，也检查真实编辑器里的插入位置和撤销 |
| 导图等插件的接入 | [公开挂载入口](../../src/openapi/render.ts)、[宿主渲染契约](../host-rendering.md) | 检查宿主更新不回写、提交失败保留草稿、父组件卸载释放句柄 |

改源码后运行 `make check`。涉及输入、布局或宿主生命周期时，再运行 `npm run test:obsidian`；它使用独立临时库。只跑受影响的一组、查看截图和报告的方法见[测试指南](../../tests/test-guide.md)。
