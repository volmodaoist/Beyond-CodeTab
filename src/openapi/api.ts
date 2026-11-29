import { assertTabStructure, parseTabs, serializeTabs } from "../core/tabs/syntax";
import { CodeTabError, CodeTabErrorCode } from "../core/tabs/errors";
import { copyTab } from "../core/tabs/operations";
import type { CodeTabApi, CodeTabHandle, CodeTabRenderOptions, SharedCompletion } from "./types";
import type { CompletionEngine } from "../core/completion";

/** 组合宿主挂载函数与共享补全能力，返回向其他插件公开的只读门面。 */
export function createCodeTabApi(
  render: (options: CodeTabRenderOptions) => Promise<CodeTabHandle>,
  completion: CompletionEngine,
): CodeTabApi {
  // 显式构造运行时接口：只收窄 TypeScript 类型，仍会把全局 configure/dispose 暴露给 JS 插件。
  const shared: SharedCompletion = {
    errorCodes: completion.errorCodes,
    languages: completion.languages,
    complete: (context) => completion.complete(context),
    registerWords: (list) => completion.registerWords(list),
    registerRule: (rule) => completion.registerRule(rule),
    list: () => completion.list(),
    getRevision: () => completion.getRevision(),
    subscribe: (listener) => completion.subscribe(listener),
  };
  const api: CodeTabApi = {
    errorCodes: Object.freeze(CodeTabErrorCode),
    completion: Object.freeze(shared),
    capabilities: Object.freeze([
      "render",
      "update",
      "snapshot",
      "transactions",
      "selection",
      "focus",
      "editing-control",
      "subscribe",
      "source-tools",
    ]),
    parse: (source) => {
      if (typeof source !== "string") {
        throw new CodeTabError(CodeTabErrorCode.InvalidOptions, "source 必须是字符串");
      }
      const tabs = parseTabs(source).map((tab) => Object.freeze(copyTab(tab)));
      return Object.freeze(tabs);
    },
    serialize: (tabs) => {
      if (!Array.isArray(tabs)) {
        throw new CodeTabError(CodeTabErrorCode.InvalidOptions, "tabs 必须是数组");
      }
      const data = tabs.map(copyTab);
      const source = serializeTabs(data);
      assertTabStructure(data, source);
      return source;
    },
    render,
  };
  return Object.freeze(api);
}
