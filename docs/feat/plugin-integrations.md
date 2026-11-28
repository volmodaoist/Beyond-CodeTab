# 对于其他插件的支持

Beyond-CodeTab 与其他插件有两种联动方式：在标签里展示其他插件的内容，或让其他插件为标签编辑器提供候选。Excalidraw 属于前者，导图中的双链补全属于后者。

`<a id="excalidraw"></a>`

## Excalidraw：在标签里翻看画板 Frame

把画板作为标签的唯一正文。有两个或更多未删除的 Frame 时，Beyond-CodeTab 会显示当前页码和前后翻页按钮，最后一页可回到第一页。无需导出图片或改变画板格式。

````markdown
```tab
tab: 架构演进
![[互联网架构演进.excalidraw.md]]
```
````

如果标签还包含说明文字、第二个嵌入，或链接已经指定 `#^frame=…` 等子区域，就按原来的 Markdown 渲染。Excalidraw 未启用、无法解析文件、读不到场景或只有一个 Frame，也不会接管预览。

### 页序和当前页

1. 有限数值 `customData.slideshow.order` 优先，升序排列；没有显式顺序的排在后面。
2. 同一顺序内，有名称的 Frame 优先，名称按自然顺序排列（`2` 在 `10` 之前）。
3. 名称相同或都为空时，依次比较 `y`、`x` 和 Frame ID。

首次打开显示第一页。插件在内存里按标签组、标签索引和画板路径记住 **Frame ID**，不把当前页写回笔记。修改画板后，仍存在的当前 Frame 保持选中；若已删除，则选取原索引处或最后一个可用 Frame。少于两页时，已挂载的组件会隐藏控件并恢复完整画板嵌入，无需重新打开笔记。

### 维护与验证

- **识别、排序或页链接：** [excalidrawFrame.ts](../../src/components/MultiTab/excalidrawFrame.ts) 将目标页表示为 `![[画板.excalidraw.md#^frame=<id>]]`，保留原嵌入的别名或尺寸参数。不生成旁路 SVG。
- **Excalidraw 升级后不显示翻页：** [excalidrawApi.ts](../../src/components/MultiTab/excalidrawApi.ts) 探测 `isExcalidrawFile()` 和 `getSceneFromFile()`。从这个适配器查起，不要在标签组件中解析 `compressed-json`。
- **翻页、动画或资源释放：** [excalidrawFrameDeck.ts](../../src/components/MultiTab/excalidrawFrameDeck.ts) 先渲染目标页，再释放旧页；过渡期间忽略重复点击。控件属于 Code Tab，不插入 Excalidraw 的工具栏。[组件样式](../../src/components/MultiTab/excalidrawFrameDeck.css) 处理位移和减少动态效果的偏好。

纯解析和排序可用 `node --test tests/components/MultiTab/excalidrawFrame.test.mjs` 验证。要验证真实画布、页码与翻页，先构建插件，再按[测试指南](../../tests/test-guide.md)设置 `CODE_TAB_EXCALIDRAW_PLUGIN` 并运行 `tests/obsidian/markdown-content.mjs`；未配置时该可选用例会跳过。
