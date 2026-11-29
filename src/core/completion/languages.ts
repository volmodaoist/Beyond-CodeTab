const ALIASES: Record<string, string> = {
  "c++": "cpp",
  cxx: "cpp",
  cc: "cpp",
  python: "python",
  python3: "python",
  py: "python",
  js: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  golang: "go",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
};

/** 去掉空白并将语言别名映射为规范名；未知名称保留为小写。 */
export function normalizeCompletionLanguage(value: string): string {
  const language = value.trim().toLowerCase();
  return ALIASES[language] ?? language;
}
