# 可移植代码补全 Core

## 当前范围

内置 Java、C、C++、Python、JavaScript、TypeScript、Go、Shell 的关键词及常见库、类型、命令词汇。

- 别名包括 py/python3、js/jsx、ts/tsx、c++/cc/cxx、golang、sh/bash/zsh。
- 补全使用前缀与正则规则，不进行类型推断、LSP 或代码执行。
- snippet 占位符、自动导入、系统头文件索引和文档词汇 provider 尚未实现。
- 目前字符串与注释不会通过语法树自动屏蔽，规则提供者可根据 context 自行过滤。

## 可复制的边界

运行时代码只导入本目录模块，输入正文、UTF-16 光标、语言、文档及版本，输出候选和替换区间。不依赖 Obsidian、CodeMirror、DOM、Vault、网络或文件系统。

目录包含 types/errors/languages/profiles/engine/index.ts、README、LICENSE 与独立 tests (测试只要求 Node.js 与 esbuild)

复制整个目录即可使用，详见 [模块 README](../../src/core/completion/README.md)。

## 独立引擎接口

下表适用于自己创建的引擎。通过 `api.completion` 借用引擎时，只使用查询、订阅、注册及注册返回的清理函数，见[共享接口文档](../../src/openapi/api-doc.md)。

| 方法                                             | 行为                                         |
| ------------------------------------------------ | -------------------------------------------- |
| `createCompletionEngine()`                     | 创建独立引擎及八种语言内置词表               |
| `registerWords(list)` / `registerRule(rule)` | 注册唯一 id，返回清理函数                    |
| `replaceWords(list)` / `replaceRule(rule)`   | 替换已存在 id；旧清理不会删除新版本          |
| `unregister(id)`                               | 删除普通注册项，返回是否删除                 |
| `list()`                                       | 冻结的注册项信息副本                         |
| `complete(context)`                            | 异步聚合、去重、排序，最多返回 200 项        |
| `configure(configuration)`                     | 整体校验后替换用户声明配置，失败保留旧配置   |
| `getRevision()` / `subscribe(listener)`      | 注册版本与变化通知，返回取消函数             |
| `dispose()`                                    | 关闭独立引擎；共享实例由 Beyond-CodeTab 释放 |

词条可以是字符串或 `{ label, insertText?, detail?, boost? }`。注册 id 建议加插件前缀，languages 可用别名或 `"*"`。`config:` 为声明配置保留；内置项使用 `builtin:`，接入插件避免覆盖它们。

规则恰好提供 words 或 complete 回调之一，可加 RegExp match。match 匹配光标前当前行的末尾，复制正则并移除 g/y，不修改调用者的 lastIndex。词表规则按 label 前缀过滤，默认只替换当前词；函数规则自行返回包含光标的有效正文区间。

`CompletionErrorCode` 是独立枚举：InvalidContext、InvalidRule、DuplicateId、NotFound、Cancelled、Stale、Disposed。通过 engine.errorCodes 访问运行时枚举。

## 用户 JSON 配置

设置页编辑后点击“应用补全配置”完成校验、写盘与生效。无效 JSON 或正则保留原配置。重载插件会恢复；保存时字符串词条规范化为 label 对象。

```json
{
  "wordLists": [
    {
      "id": "project-commands",
      "languages": ["shell"],
      "words": ["deployLocal", { "label": "greet", "insertText": "echo hello", "boost": 20 }]
    }
  ],
  "rules": [
    {
      "id": "docker-commands",
      "languages": ["shell"],
      "match": "docker\\s+\\w*$",
      "words": ["composeLocal"]
    }
  ]
}
```

parseCompletionConfiguration 接收 unknown 并验证，缺省数组按空处理，配置 id 跨词表/规则唯一。声明只支持词表与正则字符串，不能提供代码回调，不使用 eval。configure 不影响其他插件的普通注册项；API 注册项不持久化，注册插件每次加载需重新注册。
