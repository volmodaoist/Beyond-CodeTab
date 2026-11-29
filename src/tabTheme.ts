export const tabThemes = {
  paper: "暖纸",
  mist: "雾蓝",
  sage: "鼠尾草绿",
  native: "Obsidian 原色",
} as const;

export type TabTheme = keyof typeof tabThemes;

export function readTabTheme(value: unknown): TabTheme {
  for (const theme of Object.keys(tabThemes) as TabTheme[]) {
    if (theme === value) {
      return theme;
    }
  }
  return "paper";
}

export type ThemeMode = "light" | "dark";
export type TabThemeSettings = Record<ThemeMode, TabTheme>;

export function readTabThemeSettings(stored: Record<string, unknown>): TabThemeSettings {
  // 旧版的一项选择曾同时用于昼夜。未单独设置的一侧继续沿用原选择。
  const legacy = stored.tabTheme ?? stored.columnTheme;
  const themes: TabThemeSettings = {
    light: readTabTheme(stored.lightTabTheme ?? legacy),
    dark: readTabTheme(stored.darkTabTheme ?? legacy),
  };
  return themes;
}
