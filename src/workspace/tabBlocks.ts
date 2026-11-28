import { normalizeNewlines, scanFences } from "../core/markdown/fences";

import type { TabFenceKind } from "../core/tabs/layout";

export interface TabBlock {
  kind: TabFenceKind;
  referenceId?: string;
  referenceEnd?: number;
  start: number;
  end: number;
  line: number;
  anchorLine: number;
  source: string;
  marker: string;
  indent: string;
  newline: string;
}

/** 定位与引用共用同一组原文坐标。示例围栏里的 tab 声明不是笔记块。 */
export function* scanTabBlocks(text: string): Generator<TabBlock> {
  for (const fence of scanFences(text)) {
    const kind = fence.info.trimEnd();
    if (kind !== "tab" && kind !== "tab2") {
      continue;
    }
    const reference = text.slice(fence.end).match(/^\r?\n\^([a-zA-Z0-9-]+)[ \t]*(?=\r?\n|$)/);
    const block: TabBlock = {
      kind,
      start: fence.start,
      end: fence.end,
      line: fence.firstLine,
      anchorLine: fence.lastLine + 1,
      source: normalizeNewlines(text.slice(fence.from, fence.to)),
      marker: fence.marker,
      indent: text.slice(fence.start, text.indexOf(fence.marker, fence.start)),
      newline: text[fence.from - 2] === "\r" ? "\r\n" : "\n",
    };
    // 编辑只替换到 end，保留下方原生块锚点；删除整组才一并移除到 referenceEnd。
    if (reference) {
      block.referenceId = reference[1];
      block.referenceEnd = fence.end + reference[0].length;
    }
    yield block;
  }
}

export function findTabBlock(
  text: string,
  expectedSource: string,
  expectedLine: number,
  kind: TabFenceKind = "tab",
): TabBlock | null {
  // 行号只用于同内容块之间的选择，不能单凭旧行号覆盖已经变化的正文。
  const expected = normalizeNewlines(expectedSource);
  let nearest: TabBlock | null = null;
  for (const block of scanTabBlocks(text)) {
    if (
      block.kind === kind &&
      block.source === expected &&
      (!nearest || Math.abs(block.line - expectedLine) < Math.abs(nearest.line - expectedLine))
    ) {
      nearest = block;
    }
  }
  return nearest;
}

export function createTabFence(
  source: string,
  marker: string,
  indent: string,
  newline = "\n",
  kind: TabFenceKind = "tab",
): string {
  let longest = 2;
  // 外层 fence 必须长于内部同类 fence，否则嵌套代码块会提前关闭 tab 容器。
  for (const line of normalizeNewlines(source).split("\n")) {
    const match = line.match(/^ {0,3}([\x60~]+)/);
    if (match && match[1][0] === marker) {
      longest = Math.max(longest, match[1].length);
    }
  }
  const fence = marker.repeat(Math.max(3, longest + 1));
  return (
    indent +
    fence +
    kind +
    newline +
    normalizeNewlines(source).replace(/\n/g, newline) +
    newline +
    indent +
    fence
  );
}
