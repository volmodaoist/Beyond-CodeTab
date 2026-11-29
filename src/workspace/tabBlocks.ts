import { normalizeNewlines, scanFences } from "../core/markdown/fences";
import { TabFenceKind } from "../core/tabs/layout";

/** 笔记中标签块的原文 UTF-16 区间、零基行号及写回所需的围栏信息。 */
export interface TabBlock {
  kind: TabFenceKind;
  referenceId?: string;
  /** 若结束围栏下一行是 ^块锚点，这是锚点行末的排他偏移。删除整组才用它，普通编辑只替换到 end。 */
  referenceEnd?: number;
  start: number;
  end: number;
  line: number;
  /** 结束围栏的下一行（零基）；即使该行没有原生锚点也会计算。 */
  anchorLine: number;
  /** 去掉外层围栏、换行统一为 LF 的块体，用于比较；切片原文件时必须用 start 和 end。 */
  source: string;
  marker: string;
  indent: string;
  /** 开始围栏行实际使用的换行符，用于重建该块，不代表整篇笔记采用同一种换行。 */
  newline: string;
}

/** 定位与引用共用同一组原文坐标。示例围栏里的 tab 声明不是笔记块。 */
export function* scanTabBlocks(text: string): Generator<TabBlock> {
  for (const fence of scanFences(text)) {
    const info = fence.info.trimEnd();
    const kind = Object.values(TabFenceKind).find((value) => `${value}` === info);
    if (!kind) {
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

/** 查找类型和块体均匹配、最接近预期行号的块；找不到时返回 null。 */
export function findTabBlock(
  text: string,
  expectedSource: string,
  expectedLine: number,
  kind: TabFenceKind = TabFenceKind.Tabs,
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

/** 用原缩进、标记和换行包装块体，外层围栏比内部同类围栏更长。 */
export function createTabFence(
  source: string,
  marker: string,
  indent: string,
  newline = "\n",
  kind: TabFenceKind = TabFenceKind.Tabs,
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
