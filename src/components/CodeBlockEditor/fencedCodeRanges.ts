import { scanFences } from "../../core/markdown/fences";
/** 一段代码的语言和正文区间 [from, to)，以 Markdown 原文的 UTF-16 偏移计数。 */
export interface CodeRange {
  from: number;
  to: number;
  language: string;
}

const LANGUAGE_ALIASES: Record<string, string> = {
  "c++": "cpp",
  "c#": "csharp",
};

function normalizeLanguage(language: string): string {
  const normalized = language.toLowerCase();
  return LANGUAGE_ALIASES[normalized] || normalized;
}

/** 扫描 Markdown 围栏并返回正文区间；高亮模块只负责消费区间和 Prism 分词。 */
export function findFencedCodeRanges(source: string): CodeRange[] {
  return Array.from(scanFences(source), (fence) => {
    const range: CodeRange = {
      from: fence.from,
      to: fence.to,
      language: normalizeLanguage(fence.language),
    };
    return range;
  });
}
