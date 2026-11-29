import { TabFenceKind } from "./core/tabs/layout";
import { Plugin } from "obsidian";
import type { Command } from "obsidian";
import { registerApiDiscovery } from "./apiDiscovery";
import { createPluginApi } from "./openapi";
import type { CodeTabApi } from "./openapi";
import { createCompletionEngine, parseCompletionConfiguration } from "./core/completion";
import type { CompletionConfiguration, CompletionEngine } from "./core/completion";
import { CompletionSettingsTab, emptyCompletionConfiguration } from "./completionSettings";
import { TabTheme, ThemeMode, readTabThemeSettings } from "./tabTheme";
import type { TabThemeSettings } from "./tabTheme";
import { fencePairingExtension } from "./components/CodeBlockEditor";
import { registerTabReferenceNavigation } from "./workspace/tabReferenceNavigation";
import type { TabGroupController } from "./components/MultiTab";

// 外层默认使用四个反引号，内部便可直接放常见的三个反引号代码块。
const TAB_FENCE = String.fromCharCode(96).repeat(4);
const TAB_TEMPLATE = [
  TAB_FENCE + TabFenceKind.Tabs,
  "tab: 标签一",
  "内容一",
  "",
  "tab: 标签二",
  "内容二",
  TAB_FENCE,
].join("\n");

/**
 * Beyond-CodeTab 的运行时分为两条路径：
 *
 * 1. 浏览时使用公开的 MarkdownRenderer，渲染轻、布局紧凑；
 * 2. 用户点击内容后，才临时创建 Obsidian 原生 Markdown embed editor。
 *
 * 这种设计保留了原生编辑体验，又避免像上游 2.0-alpha 那样为每个标签
 * 常驻一个完整编辑器，从而减少多余 DOM、事件监听器和整页式留白。
 */
export default class CodeTabPlugin extends Plugin {
  api?: CodeTabApi;
  completion?: CompletionEngine;
  completionConfiguration = emptyCompletionConfiguration();
  tabThemes: TabThemeSettings = {
    light: TabTheme.Paper,
    dark: TabTheme.Paper,
  };
  private readonly themedGroups = new Set<HTMLElement>();
  private settingsWrite = Promise.resolve();
  private storedSettings: Record<string, unknown> = {};
  // key 为“文件路径 + tab 块起始行”，value 为当前选中的标签序号。
  // 状态仅存在于内存中，避免为了 UI 状态污染用户的 Markdown。
  activeTabs = new Map<string, number>();
  // key 同时包含 tab 块、标签序号和画板路径；value 始终使用稳定的 Frame ID。
  activeFrames = new Map<string, string>();
  referenceTargets = new Map<string, Set<TabGroupController>>();

  async onload() {
    this.registerEditorExtension(fencePairingExtension());
    registerTabReferenceNavigation(this);
    this.activeTabs.clear();
    this.activeFrames.clear();
    const completion = createCompletionEngine();
    this.completion = completion;
    this.register(() => completion.dispose());
    const stored: unknown = await this.loadData();
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      this.storedSettings = stored as Record<string, unknown>;
    }
    this.tabThemes = readTabThemeSettings(this.storedSettings);
    try {
      this.completionConfiguration = parseCompletionConfiguration(
        this.storedSettings.completion ?? emptyCompletionConfiguration(),
      );
      completion.configure(this.completionConfiguration);
    } catch (error) {
      console.error("Beyond-CodeTab: invalid stored completion configuration", error);
    }
    this.addSettingTab(new CompletionSettingsTab(this.app, this, completion));
    const runtime = createPluginApi(this, completion);
    this.api = runtime.api;

    for (const kind of Object.values(TabFenceKind)) {
      this.registerMarkdownCodeBlockProcessor(kind, (source, element, context) => {
        // 每个渲染出来的 tab 块都绑定一个生命周期组件。块离开页面时，
        // Obsidian 会卸载该组件，并清理通过组件注册的 DOM 事件。
        return runtime.renderMarkdown(source, element, context, kind);
      });
    }

    registerApiDiscovery(this, runtime.api);

    const createTabCommand: Command = {
      id: "create-tab",
      name: "创建标签组件",
      editorCallback: (editor) => {
        editor.replaceSelection(TAB_TEMPLATE);
      },
    };

    this.addCommand(createTabCommand);
  }

  onunload() {
    this.activeTabs.clear();
    this.activeFrames.clear();
    this.referenceTargets.clear();
  }

  attachTabTheme(element: HTMLElement): () => void {
    element.dataset.lightTabTheme = this.tabThemes.light;
    element.dataset.darkTabTheme = this.tabThemes.dark;
    this.themedGroups.add(element);
    return () => {
      this.themedGroups.delete(element);
      delete element.dataset.lightTabTheme;
      delete element.dataset.darkTabTheme;
    };
  }

  async saveTabTheme(mode: ThemeMode, theme: TabTheme): Promise<void> {
    const key = mode === ThemeMode.Light ? "lightTabTheme" : "darkTabTheme";
    const patch: Record<string, unknown> = {
      [key]: theme,
    };
    await this.saveSettingsPatch(patch);
    this.tabThemes[mode] = theme;
    for (const group of this.themedGroups) {
      group.dataset[key] = theme;
    }
  }

  // 两个设置控件可独立保存。按顺序合并到最新配置，避免主题和词表相互覆盖。
  private saveSettingsPatch(patch: Record<string, unknown>): Promise<void> {
    const write = this.settingsWrite.then(async () => {
      const settings: Record<string, unknown> = {
        ...this.storedSettings,
        ...patch,
      };
      await this.saveData(settings);
      this.storedSettings = settings;
    });
    this.settingsWrite = write.catch(() => {});
    return write;
  }

  async saveCompletionConfiguration(configuration: CompletionConfiguration): Promise<void> {
    const normalized = parseCompletionConfiguration(configuration);
    const patch: Record<string, unknown> = {
      completion: normalized,
    };
    await this.saveSettingsPatch(patch);
    this.completionConfiguration = normalized;
    this.completion?.configure(normalized);
  }
}
