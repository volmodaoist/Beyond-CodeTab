import type { App, Component, Editor } from "obsidian";
import type { EditorView } from "@codemirror/view";

/** 渲染实例标识与原始起始行；行号用于多个相同块之间的定位。 */
export interface TabGroupInfo {
  id: string;
  lineStart: number;
}

// 原生 embed 不在 Obsidian 公开类型中，只声明本插件实际使用的部分。
// Obsidian 公开类型都有哪些呢?
/** 原生 Markdown embed 的最小编辑接口；并非稳定的公开宿主 API。 */
export interface NativeMarkdownEmbed extends Component {
  editable: boolean;
  editor?: Editor & { cm?: EditorView };
  showEditor(): void;
}

/** 按文件扩展名向宿主查询嵌入工厂。 */
export interface MarkdownEmbedOptions {
  extension: string;
}

/** 创建临时嵌入所需的容器、来源路径与显示模式。 */
export interface MarkdownEmbedContext {
  app: App;
  linktext: null;
  sourcePath: string;
  containerEl: HTMLElement;
  displayMode: boolean;
  showInline: boolean;
  depth: number;
}

/** 带可选私有嵌入注册表的宿主；缺少工厂时使用降级编辑器。 */
export interface AppWithEmbedRegistry extends App {
  embedRegistry?: {
    getEmbedCreator(
      options: MarkdownEmbedOptions,
    ): ((context: MarkdownEmbedContext, file: null) => NativeMarkdownEmbed) | undefined;
  };
}
