import { CodeTabError, CodeTabErrorCode } from "./errors";
import type { TabData } from "./model";
import { parseFenceLine, normalizeNewlines } from "../markdown/fences";

/** 按围栏外的 tab: 声明解析块体，无声明时返回空数组。 */
export function parseTabs(source: string): TabData[] {
  // Obsidian 已去掉最外层 tab 围栏，source 只包含标签声明和正文。
  const lines = normalizeNewlines(source).split("\n");
  const tabs: TabData[] = [];
  const tabPattern = /^\s*tab:\s*(.*?)\s*$/;

  // i 始终指向下一条未处理行，由循环体推进，不在 for 末尾自动 i++。
  // 收集完一个标签后，i 停在下一条 tab: 声明上，供下一轮直接处理。
  for (let i = 0; i < lines.length;) {
    // 当有标签声明时，从下一行开始收集正文；声明前的说明也通过下面的循环扫描。
    const tabMatch = lines[i].match(tabPattern);
    if (tabMatch) {
      i++;
    }
    const bg = i;
    // 当前标签一直延续到代码块外的下一条 tab: 声明，或者 source 末尾。
    // 段落、列表、引用等普通 Markdown 逐行前进，内层代码块则整块前进。
    while (i < lines.length && !tabPattern.test(lines[i])) {
      const opening = parseFenceLine(lines[i]);
      i++;
      // 普通正文已经处理完一行，继续寻找标签边界。
      if (!opening) {
        continue;
      }

      // 已越过起始围栏，从下一行开始寻找结束围栏, 这个内层循环不检查 tab，因此代码中的声明不会截断当前标签。
      while (i < lines.length) {
        const closing = parseFenceLine(lines[i]);
        i++;
        if (
          closing &&
          closing.marker === opening.marker &&
          closing.length >= opening.length &&
          closing.suffix.trim() === ""
        ) {
          // i 已指向结束围栏的下一行，接着扫描普通正文或下一条标签声明。
          break;
        }
      }
      // 没有找到结束围栏时，i 到达末尾，剩余行全部归入这个代码块。
    }
    // 首条标签声明之前的说明和代码块只扫描、不保存；块内的 tab: 也会一起略过。
    if (!tabMatch) {
      continue;
    }

    // [bg, i) 恰好覆盖当前标签的完整正文，含内层围栏，不含下一条标签声明。
    // 只裁掉正文首尾的空行，内部空行与缩进保持原样；content 的类型是字符串。
    const contentLines = lines.slice(bg, i);
    const inlineIdentity = tabMatch[1].match(/^(?:(.*?)\s+)?\^([a-zA-Z0-9-]+)$/);
    const tab: TabData = {
      title:
        (inlineIdentity ? (inlineIdentity[1] ?? "").trimEnd() : tabMatch[1]) ||
        "标签" + (tabs.length + 1),
      content: trimBlankLines(contentLines).join("\n"),
    };
    if (inlineIdentity) {
      tab.id = inlineIdentity[2];
    }

    tabs.push(tab);
  }

  return tabs;
}

function trimBlankLines(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === "") {
    start += 1;
  }
  while (end > start && lines[end - 1].trim() === "") {
    end -= 1;
  }
  return lines.slice(start, end);
}
/** 将标签序列写成块体文本，不添加笔记的最外层围栏。 */
export function serializeTabs(tabs: readonly TabData[]): string {
  // tab: 声明之间固定留一个空行，输出稳定，后续 diff 更容易阅读。
  return tabs
    .map((tab) => {
      const header = "tab: " + tab.title;
      const identity = tab.id ? " ^" + tab.id : "";
      return tab.content ? header + identity + "\n" + tab.content : header + identity;
    })
    .join("\n\n");
}

/** tab: 和 ^id 是结构标记；结构化编辑不能悄悄增加标签或改变标题身份。 */
export function assertTabStructure(tabs: readonly TabData[], source: string): void {
  const parsed = parseTabs(source);
  if (
    parsed.length !== tabs.length ||
    parsed.some(
      (tab, index) =>
        tab.title !== tabs[index].title.trim() ||
        tab.id !== tabs[index].id ||
        tab.content !==
          trimBlankLines(normalizeNewlines(tabs[index].content).split("\n")).join("\n"),
    )
  ) {
    throw new CodeTabError(
      CodeTabErrorCode.InvalidOperation,
      "标签标题或正文与 tab: 或 ^id 语法冲突",
    );
  }
}
