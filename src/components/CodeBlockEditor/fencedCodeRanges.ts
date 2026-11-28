import { scanFences } from "../../core/markdown/fences";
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
