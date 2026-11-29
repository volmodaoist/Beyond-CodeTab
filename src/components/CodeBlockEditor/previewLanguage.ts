import { normalizeNewlines } from "../../core/markdown/fences";

/** 生成供预览器识别语言别名的 Markdown 副本，不改写用于保存的原文。 */
export function normalizePreviewFenceLanguages(markdown: string): string {
  // CodeMirror 和 MarkdownRenderer 使用的语言注册表并不完全一致。
  // 例如 CodeMirror 能直接识别 c++，然而 Prism 通常要求 cpp；这里集中维护差异。
  const aliases: Record<string, string> = {
    "c++": "cpp",
    "c#": "csharp",
  };

  return normalizeNewlines(markdown)
    .split("\n")
    .map((line) =>
      line.replace(
        /^( {0,3}[\x60~]{3,}\s*)(c\+\+|c#)(?=\s|$)(.*)$/i,
        (_match: string, prefix: string, language: string, suffix: string) =>
          prefix + aliases[language.toLowerCase()] + suffix,
      ),
    )
    .join("\n");
}
