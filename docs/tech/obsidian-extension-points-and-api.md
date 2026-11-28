# Obsidian API：按任务找入口

要让一个代码块显示为标签页，用 `registerMarkdownCodeBlockProcessor()` 告诉 Obsidian **何时调用插件**；要在标签面板里显示正文，再调用 `MarkdownRenderer.render()`。这是两件事：前者注册入口，后者使用宿主能力。要从头跑通这个例子，见[插件开发入门](obsidian-plugin-development-guide.md)。

## 本插件实际用到哪些入口？

| 任务 | Obsidian 入口 | 本仓库中的用法 |
| --- | --- | --- |
| 在光标处插入模板 | `addCommand()` 的 `editorCallback` | [main.ts](../../src/main.ts) 调用 `editor.replaceSelection()`。命令只插入文本，代码块处理器负责渲染。 |
| 渲染 Markdown 和内部链接 | `MarkdownRenderer.render()`、`MarkdownRenderChild` | [挂载层](../../src/openapi/render.ts) 管理生命周期；[预览层](../../src/components/MultiTab/tabPreview.ts) 提供来源路径和预览组件。 |
| 修改编辑行为 | `registerEditorExtension()`、CodeMirror 6 | [main.ts](../../src/main.ts) 注册笔记编辑器的围栏配对；[TabEditor](../../src/components/MultiTab/tabEditor.ts) 另给临时编辑器安装围栏保护、着色和补全。改变类型时不需要重建编辑器。 |
| 给标签增加操作 | `Menu`、`Modal`、`Notice` | [tabActions.ts](../../src/components/MultiTab/tabActions.ts) 弹出删除确认，再交给标签组执行；菜单本身不写文件。 |
| 保存笔记内容 | `app.vault.process()` | [notePersistence.ts](../../src/workspace/notePersistence.ts) 在同步转换回调里核对旧块体，再返回新文本。仅先 `read()` 再 `modify()` 不能提供同样的读改写保证。 |
| 从引用跳回标签 | `registerObsidianProtocolHandler()`、`metadataCache`、`WorkspaceLeaf.openFile()` | [引用定位](../../src/workspace/tabReferences.ts) 优先查块缓存，必要时查正文；[跳转处理](../../src/workspace/tabReferenceNavigation.ts) 打开文件并选中目标页，不强制切换阅读模式。 |
| 保存补全配置 | `PluginSettingTab`、`loadData()`、`saveData()` | [补全设置页](../../src/completionSettings.ts) 接收 JSON，校验后应用。配置在插件的 `data.json`，不在笔记正文。 |

## 让资源与使用它的界面一起卸载

代码块从页面消失时，插件本身可能还在运行。因此把每个渲染块的子组件交给 `context.addChild()`，把临时编辑器挂在对应面板下，而不是把所有监听器都挂到 `Plugin`。

- DOM 事件用 `registerDomEvent()`；`vault.on()`、`workspace.on()` 返回的订阅用 `registerEvent()` 登记。
- 需要捕获阶段的原生监听时，用 `register(cleanup)` 登记对应的移除操作。弹出窗口有自己的 `Document`，监听和弹层应使用容器所属的窗口。
- 外部插件借用补全时，保留 `registerWords()` 或 `registerRule()` 返回的清理函数，卸载时调用。它不拥有全局引擎，见[共享补全接口](../../src/openapi/api-doc.md)。

## 哪些能力不能只看类型名？

`Editor` 是操作**已有编辑器**的公开接口。Beyond-CodeTab 在面板里创建原生 Markdown 编辑器用的是 `app.embedRegistry.getEmbedCreator()`；`showEditor()`、`editor.cm` 也属于宿主内部集成。[本地类型声明](../../src/components/MultiTab/types.ts) 只描述用到的形状，不是宿主的兼容承诺。原生编辑器创建失败时回退到 textarea，仍可编辑、取消和保存，不提供 CodeMirror 补全。

同样，Excalidraw 的场景读取来自另一个插件，不是 Obsidian API。只在[适配器](../../src/components/MultiTab/excalidrawApi.ts)中探测其能力，缺失时保留普通嵌入。

## 要做 Code Tab 之外的功能

- **独立侧栏或页面：** 用 `registerView()` 注册 `ItemView`，再通过 workspace 打开对应 leaf。只增强笔记内的一个代码块，不需要注册视图。
- **笔记属性和索引：** 改 frontmatter 用 `fileManager.processFrontMatter()`；查标题、链接和块 ID 用 `metadataCache.getFileCache()`。索引可能晚于文件写入，修改缓存对象不会保存笔记。
- **输入建议：** 宿主 Markdown 编辑器可注册 `EditorSuggest`；自建 CodeMirror 会话则应把补全扩展装到自己的实例上，才能控制作用范围与卸载时机。

本项目开发依赖是 `obsidian@1.13.1`。安装依赖后，在编辑器中跳转到 `node_modules/obsidian/obsidian.d.ts` 查看完整签名、`@since` 和 `@deprecated`。例如 `registerBasesView()` 自 1.10.0、`registerCliHandler()` 自 1.12.2、声明式设置页自 1.13.0 起提供；编译通过不等于旧宿主具备这些能力。更多入口见[官方 API 参考](https://docs.obsidian.md/Reference/TypeScript+API/Plugin)和[官方示例插件](https://github.com/obsidianmd/obsidian-sample-plugin)。
