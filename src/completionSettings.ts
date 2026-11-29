import { Notice, PluginSettingTab } from "obsidian";
import type {
  App,
  Setting,
  SettingDefinitionItem,
  SettingDefinitionRender,
  SettingDefinitionEmpty,
} from "obsidian";
import { parseCompletionConfiguration } from "./core/completion";
import type { CompletionConfiguration, CompletionEngine } from "./core/completion";
import { ThemeMode, tabThemes, readTabTheme } from "./tabTheme";
import type CodeTabPlugin from "./main";

/** 创建没有用户词表和规则的设置；内置词表由引擎加载。 */
export function emptyCompletionConfiguration(): CompletionConfiguration {
  const configuration: CompletionConfiguration = {
    wordLists: [],
    rules: [],
  };
  return configuration;
}

/** 将配色和补全草稿写入插件设置，保存失败时保留输入供重试。 */
export class CompletionSettingsTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: CodeTabPlugin,
    private readonly engine: CompletionEngine,
  ) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const themes = Object.values(ThemeMode).map((mode) => this.themeSetting(mode));
    const completion: SettingDefinitionRender = {
      name: "自定义代码补全",
      desc: "使用 JSON 添加 wordLists 或带正则 match 的 rules。每项包含 id、languages 和 words；规则匹配光标前当前行，默认只替换正在输入的词。配置仅提供词表和正则，不执行代码。",
      render: (setting) => this.renderCompletion(setting),
    };
    const languages: SettingDefinitionEmpty = {
      name: "内置补全语言",
      desc: this.engine.languages.join("、"),
    };
    return [...themes, completion, languages];
  }

  private themeSetting(mode: ThemeMode): SettingDefinitionRender {
    const definition: SettingDefinitionRender = {
      name: mode === ThemeMode.Light ? "日间标签配色" : "夜间标签配色",
      render: (setting) => {
        setting.addDropdown((dropdown) => {
          dropdown.addOptions(tabThemes).setValue(this.plugin.tabThemes[mode]);
          dropdown.selectEl.setAttribute("data-testid", `code-tab-theme-${mode}`);
          dropdown.onChange(async (value) => {
            dropdown.setDisabled(true);
            try {
              await this.plugin.saveTabTheme(mode, readTabTheme(value));
            } catch (error) {
              dropdown.setValue(this.plugin.tabThemes[mode]);
              new Notice(error instanceof Error ? error.message : "标签配色保存失败");
            } finally {
              dropdown.setDisabled(false);
            }
          });
        });
      },
    };
    return definition;
  }

  private renderCompletion(setting: Setting): void {
    // 草稿属于本次渲染的输入框，而不是用于搜索索引的设置定义。
    let draft = JSON.stringify(this.plugin.completionConfiguration, null, 2);
    let saving = false;
    setting.controlEl.addClass("code-tab-completion-controls");
    setting.addTextArea((area) => {
      area.setValue(draft);
      area.inputEl.rows = 14;
      area.inputEl.cols = 50;
      area.inputEl.setAttribute("data-testid", "code-tab-completion-config");
      area.onChange((value) => {
        draft = value;
      });
    });
    setting.addButton((button) => {
      button.setButtonText("应用补全配置");
      button.setCta();
      button.buttonEl.setAttribute("data-testid", "code-tab-completion-config-save");
      button.onClick(async () => {
        if (saving) {
          return;
        }
        saving = true;
        button.setDisabled(true);
        try {
          const configuration = parseCompletionConfiguration(JSON.parse(draft));
          await this.plugin.saveCompletionConfiguration(configuration);
          new Notice("补全配置已应用");
        } catch (error) {
          new Notice(error instanceof Error ? error.message : "补全配置无效");
        } finally {
          saving = false;
          button.setDisabled(false);
        }
      });
    });
  }
}
