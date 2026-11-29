# Beyond-CodeTab 测试

测试脚本随项目保存在本目录，使用 Node.js 20 或更高版本。真实界面回归还需要本机安装 Obsidian。

## 运行命令

在项目根目录执行：

```bash
npm ci
npm run lint:check          # 只读检查代码规则与格式，CI 和提交钩子可用
npm test                    # 解析、回写、围栏、高亮、OpenAPI 操作和补全 Core 测试
npm run test:obsidian        # 先构建，再运行八组真实 Obsidian 界面测试
```

默认隐藏独立测试窗口。需要观察点击、输入和切换用例的过程时：

```bash
CODE_TAB_SHOW_TEST_WINDOW=1 npm run test:obsidian
```

只调试一组界面测试时，先构建当前源码：

```bash
npm run build
node tests/obsidian/inline-edit.mjs
# 或运行标签栏和语言框的测试
node tests/obsidian/tab-controls.mjs
# 或运行表格、Markdown 转换与嵌入测试
node tests/obsidian/markdown-content.mjs
# 或逐帧检查表格进入编辑时是否抖动，以及表格前后的键盘输入
node tests/obsidian/table-transition.mjs
# 或运行标题与删除操作测试
node tests/obsidian/tab-actions.mjs
# 或运行公开接口、代码补全及设置恢复测试
node tests/obsidian/openapi-completion.mjs
# 或运行围栏配对、工具栏及稳定引用测试
node tests/obsidian/fence-toolbar-reference.mjs
# 或检查补全弹层在卡片之外的可见性和点击保存
node tests/obsidian/completion-popup.mjs
```

如果本机已有 Excalidraw，可把插件目录传给测试，验证真实画布嵌入：

```bash
CODE_TAB_EXCALIDRAW_PLUGIN='/你的仓库/.obsidian/plugins/obsidian-excalidraw-plugin' \
  node tests/obsidian/markdown-content.mjs
```

测试只把 `main.js`、`styles.css`、`manifest.json` 复制到临时仓库，并创建一张自己的测试画布。未设置该变量时只跳过 Excalidraw 用例，普通嵌入仍会验证。

## 按源码找单元测试

`tests/` 的单测按 `src/` 下的职责归档。例如，改 `src/components/MultiTab/tabSession.ts` 时，可以单独运行：

```bash
node --test tests/components/MultiTab/tabSession.test.mjs
```

- `core/tabs/`：标签语法、序列化和增删改移。
- `components/CodeBlockEditor/`、`components/MultiTab/`：编辑器和标签组件行为。
- `workspace/`：笔记回写、冲突保护和引用定位。
- `openapi/`：插件接入方可见的接口契约。

`npm test` 使用 Node 内置测试发现，递归运行 `*.test.mjs`，包括随可移植模块保留在 `src/core/completion/tests/` 的补全测试。真实宿主脚本仍放在 `tests/obsidian/`，不由单测入口启动。

## 脚本分工与产物

| 文件 | 验证内容 |
| --- | --- |
| [obsidian/host.mjs](obsidian/host.mjs) | 创建临时仓库，安装当前构建产物，启动本机 Obsidian，通过 Playwright 连接调试端口，结束后关闭测试进程 |
| [obsidian/inline-edit.mjs](obsidian/inline-edit.mjs) | 点击前后尺寸及逐字符高亮、回车/粘贴、自然增高/收缩、撤销/重做、保存/取消、围栏保护及降级输入 |
| [obsidian/tab-controls.mjs](obsidian/tab-controls.mjs) | 加号与中英文标签的对齐、新增标签、语言输入与即时高亮、重复点击和写入失败处理 |
| [obsidian/markdown-content.mjs](obsidian/markdown-content.mjs) | 表格及逐单元格尺寸、保存/取消、Markdown 类型转换、第三方处理器和原生嵌入；可选真实 Excalidraw |
| [obsidian/table-transition.mjs](obsidian/table-transition.mjs) | 单击、快速双击及正常间隔双击的逐帧尺寸，方向键移到表格前后时的空行和文字输入 |
| [obsidian/tab-actions.mjs](obsidian/tab-actions.mjs) | 原地重命名、确认删除、取消、最后一页、删除后的索引、冲突及重复确认 |
| [fixtures/table.md](fixtures/table.md) | 中文长文本与行内代码混合的表格，用于重现点击后的上下位移 |
| [obsidian/openapi-completion.mjs](obsidian/openapi-completion.mjs) | 公开句柄、事务、冲突、卸载、迟到结果、CRLF、八种语言补全、自定义词表/规则及设置重载 |
| [obsidian/fence-toolbar-reference.mjs](obsidian/fence-toolbar-reference.mjs) | 三/四反引号配对和撤销、完整正文及草稿复制、引用保存与失败保护、重复引用不写盘、原生块引用与嵌入、跳转保留阅读/实时预览/源码模式、文首块、已有目标标签页复用、改名排序和删除后的引用 |
| [obsidian/completion-popup.mjs](obsidian/completion-popup.mjs) | 补全弹层不被卡片裁切、候选完整可见且可点击、移入候选不自动保存、弹层不撑高卡片、保存后清理；覆盖阅读/实时预览、明暗主题和宽窄窗口 |

八组界面测试分别启动一个临时 Obsidian 进程，各组按用例切换阅读视图、实时预览、明暗主题和窗口宽度。这就是可见模式下会看到多种用例反复切换的原因。测试使用临时笔记，日常仓库中的内容不参与运行。

每组测试会打印 `Artifacts: .../code-tab-e2e-...`。该目录保留截图、`report.json`、`obsidian.log` 和测试仓库中的 Markdown；失败时另存 `failure.png`。对齐测试还会保存宽、窄窗口下标签组件的局部截图。

默认应用路径为 `/Applications/Obsidian.app`。可用 `CODE_TAB_OBSIDIAN_BIN` 指定可执行文件，用 `CODE_TAB_OBSIDIAN_DATA` 指定包含 `obsidian-版本.asar` 的应用数据目录。快捷键用例目前按 macOS 编写。

## 快速定位组件

组件使用 `data-testid` 作为稳定的自动化定位标识，样式和文案变化时仍可按组件用途查找。标识允许在多个标签组中重复，操作前先限定目标标签组。

| `data-testid` | 组件 |
| --- | --- |
| `code-tab-group` | 整个标签组件 |
| `code-tab-list` | 标签栏 |
| `code-tab-tab` | 单个标签按钮 |
| `code-tab-add` | 新增标签按钮 |
| `code-tab-panel` | 单个标签内容面板 |
| `code-tab-editor` | 编辑态的编辑器容器 |
| `code-tab-language` | 渲染类型输入框（沿用已有标识，支持 Markdown、代码语言和插件类型名） |
| `code-tab-rename` | 标题编辑输入框 |
| `code-tab-delete-dialog` | 删除确认弹窗 |
| `code-tab-delete-confirm` | 确认删除按钮 |
| `code-tab-delete-cancel` | 取消删除按钮 |
| `code-tab-completion-config` | 设置页补全 JSON 输入框 |
| `code-tab-completion-config-save` | 校验并应用配置按钮 |
| `code-tab-copy` | 复制当前标签完整内容 |
| `code-tab-reference` | 生成并复制当前标签引用 |
| `code-tab-edit` | 打开整个标签组的原生源码 |
| `code-tab-fallback` | 原生编辑器不可用时的 textarea |

例如，用 Playwright 定位当前可见的第一个标签组件：

```js
const group = page.getByTestId("code-tab-group").filter({ visible: true }).nth(0);
await group.getByTestId("code-tab-add").click();

const panel = group.getByTestId("code-tab-panel").filter({ visible: true });
await panel.locator("pre").click();
await group.getByTestId("code-tab-language").fill("python");
await group.getByTestId("code-tab-language").press("Meta+Enter");
```

Obsidian 可能同时保留阅读视图与实时预览的 DOM，因此测试需要筛选可见组件。同组内可继续按 `getByRole("tab", { name: "tab1" })` 查找标题，或用 `getByTestId("code-tab-tab").nth(0)` 按顺序定位。

标签和内容面板已有 `code-tab-tab-<分组哈希>-<序号>`、`code-tab-panel-<分组哈希>-<序号>` 形式的 DOM `id`，用于 `aria-controls` / `aria-labelledby` 关联。这些值依赖笔记路径、块位置和标签顺序；自动化脚本统一使用上表的语义标识。

补全弹窗使用 `code-tab__completion-tooltip` 类，每个编辑器有独立 token。新版 Obsidian 设置页可能使用独立窗口，接口回归会连接该窗口验证配置。
