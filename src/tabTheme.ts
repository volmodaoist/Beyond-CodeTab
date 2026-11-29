/** 可保存的配色标识；中文名称仅用于设置界面。 */
export enum TabTheme {
  Paper = "paper",
  Mist = "mist",
  Sage = "sage",
  Native = "native",
}

export const tabThemes: Record<TabTheme, string> = {
  [TabTheme.Paper]: "暖纸",
  [TabTheme.Mist]: "雾蓝",
  [TabTheme.Sage]: "鼠尾草绿",
  [TabTheme.Native]: "Obsidian 原色",
};

/** 识别已保存的配色值，缺失或未知时回退为暖纸。 */
export function readTabTheme(value: unknown): TabTheme {
  for (const theme of Object.values(TabTheme)) {
    if (theme === value) {
      return theme;
    }
  }
  return TabTheme.Paper;
}

/** 独立保存配色的宿主明暗模式。 */
export enum ThemeMode {
  Light = "light",
  Dark = "dark",
}

/** 日间和夜间分别选择配色，普通与双栏标签共用这组选择。 */
export type TabThemeSettings = Record<ThemeMode, TabTheme>;

/** 读取昼夜配色；旧版的单项配色作为未独立设置一侧的默认值。 */
export function readTabThemeSettings(stored: Record<string, unknown>): TabThemeSettings {
  // 旧版的一项选择曾同时用于昼夜。未单独设置的一侧继续沿用原选择。
  const legacy = stored.tabTheme ?? stored.columnTheme;
  const themes: TabThemeSettings = {
    light: readTabTheme(stored.lightTabTheme ?? legacy),
    dark: readTabTheme(stored.darkTabTheme ?? legacy),
  };
  return themes;
}
