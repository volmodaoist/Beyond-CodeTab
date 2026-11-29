import { loadPrism, MarkdownRenderer } from "obsidian";
import type { App, Component } from "obsidian";
import { normalizePreviewFenceLanguages } from "../CodeBlockEditor/previewLanguage";
import { codeHighlighting, mixedCodeHighlighting } from "../CodeBlockEditor";
import type { CodeHighlighting, PrismTokenizer } from "../CodeBlockEditor";
import type CodeTabPlugin from "../../main";
import { TabContentKind, readTabContent } from "./tabContent";
import { ExcalidrawFrameDeck } from "./excalidrawFrameDeck";

function isPrismTokenizer(value: unknown): value is PrismTokenizer {
  return (
    typeof value === "object" &&
    value !== null &&
    "languages" in value &&
    typeof value.languages === "object" &&
    value.languages !== null &&
    "tokenize" in value &&
    typeof value.tokenize === "function" &&
    "hooks" in value &&
    typeof value.hooks === "object" &&
    value.hooks !== null &&
    "run" in value.hooks &&
    typeof value.hooks.run === "function"
  );
}

async function loadHostPrism(): Promise<PrismTokenizer> {
  const prism: unknown = await loadPrism();
  if (!isPrismTokenizer(prism)) {
    throw new Error("宿主未提供 Prism 分词接口");
  }
  return prism;
}

/** 所有预览统一使用宿主的公开渲染器，保留 Markdown、嵌入及第三方处理器的能力。 */
export async function renderTabPreview(
  plugin: CodeTabPlugin,
  component: Component,
  panel: HTMLElement,
  sourcePath: string,
  source: string,
  stateKeyPrefix: string,
  isCurrent: () => boolean = () => true,
): Promise<CodeHighlighting | null> {
  const app: App = plugin.app;
  const content = readTabContent(source);
  if (content.kind === TabContentKind.Markdown) {
    const deckOptions: Parameters<typeof ExcalidrawFrameDeck.create>[0] = {
      app,
      panel,
      sourcePath,
      source: content.editorSource,
      stateKeyPrefix,
      activeFrames: plugin.activeFrames,
    };
    const deck = await ExcalidrawFrameDeck.create(deckOptions);
    if (!isCurrent()) {
      return null;
    }
    if (deck) {
      component.addChild(deck);
      try {
        await deck.initialize();
        return null;
      } catch (error) {
        component.removeChild(deck);
        panel.empty();
        console.warn("Beyond-CodeTab: falling back from Excalidraw Frame Deck", error);
      }
    }
  }

  // 部分语言名在编辑器里能识别，但 MarkdownRenderer 只接受 Prism 的规范别名。
  // 这里只转换交给预览器的副本，用户源文件中的 c++、c# 等写法保持不变。
  const previewSource = normalizePreviewFenceLanguages(
    content.kind === TabContentKind.Code ? content.source : content.editorSource,
  );
  await MarkdownRenderer.render(app, previewSource, panel, sourcePath, component);
  if (!isCurrent()) {
    return null;
  }
  if (content.kind !== TabContentKind.Code) {
    const prism = await loadHostPrism();
    return mixedCodeHighlighting(prism);
  }

  // 普通代码提前准备相同的着色，点击时无需异步等待；图表等处理器仍由宿主生成预览。
  return loadCodeHighlighting(content.renderType);
}

/** 加载宿主 Prism，按渲染类型返回可安装的着色扩展。 */
export async function loadCodeHighlighting(renderType: string): Promise<CodeHighlighting> {
  const prism = await loadHostPrism();
  const normalized = normalizePreviewFenceLanguages("```" + renderType).slice(3);
  return codeHighlighting(prism, normalized);
}
