// 单行围栏的解析结果；是否构成结束围栏，由调用方结合起始围栏判断。
interface FenceLine {
  marker: string; // 单个围栏字符：反引号或波浪号。
  length: number; // 围栏标记的字符数量，不包含行首空格。
  suffix: string; // 围栏之后的原始文本，如 python、空字符串或空白。
}

/**
 * 识别行首允许有 0～3 个普通空格的围栏行，匹配失败返回 null。
 * \x60 表示反引号；第一个捕获组是围栏标记，第二个是其后的文本。
 * 返回具名字段，让调用方通过 marker、length、suffix 获取类型提示。
 */
export function parseFenceLine(line: string): FenceLine | null {
  const match = line.match(/^ {0,3}(\x60{3,}|~{3,})(.*)$/);
  if (!match) {
    return null;
  }
  const marks = match[1];
  const result: FenceLine = {
    marker: marks[0],
    length: marks.length,
    suffix: match[2],
  };

  return result;
}

/** 将 CRLF 和 CR 转为 LF，返回供解析或内容比较使用的副本。 */
export function normalizeNewlines(value: string): string {
  // 内部统一按 LF 计算；真正回写时会恢复源文件原本的换行风格。
  // 这个函数是作用是把文件解析变成标签数据，并且把编辑之后的数据回写笔记 (处理 \r, \r\n 两种情况)
  return value.replace(/\r\n?/g, "\n");
}

/** UTF-16 区间：[start, end) 含两端围栏，不含结束行后的换行；[from, to) 只含正文。 */
export interface MarkdownFence {
  start: number;
  end: number;
  from: number;
  to: number;
  language: string;
  /** 区分起止围栏紧邻与中间有一个空正文行；这两种情况都可能有 from === to。 */
  hasBodyLine: boolean;
  /** 开始围栏标记后的原始文本，保留空白和附加参数；language 只取第一个词。 */
  info: string;
  /** 开始围栏的零基行号；lastLine 是结束围栏所在行，也计入这个块。 */
  firstLine: number;
  lastLine: number;
  marker: string;
}

/** 坐标基于原文；紧邻的两行围栏也是合法代码块，但没有可放置光标的正文行。 */
export function* scanFences(source: string): Generator<MarkdownFence> {
  const lines = source.split("\n");
  let offset = 0;
  let opening: FenceLine | null = null;
  let start = 0;
  let from = 0;
  let firstLine = 0;
  for (const [index, raw] of lines.entries()) {
    // 匹配时去掉 CR，累计偏移仍用 raw；否则混合换行笔记里的切片会逐行错位。
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const mark = parseFenceLine(line);
    if (mark && !opening) {
      if (mark.marker !== "`" || !mark.suffix.includes("`")) {
        opening = mark;
        firstLine = index;
        start = offset;
        from = offset + raw.length + 1;
      }
    } else if (
      mark &&
      opening &&
      mark.marker === opening.marker &&
      mark.length >= opening.length &&
      !mark.suffix.trim()
    ) {
      const fence: MarkdownFence = {
        start,
        end: offset + line.length,
        info: opening.suffix,
        firstLine,
        lastLine: index,
        marker: opening.marker,
        from,
        // 扣掉结束围栏前的换行；两端围栏紧邻时，正文是 [from, from)。
        to: Math.max(from, offset - (source[offset - 2] === "\r" ? 2 : 1)),
        language: opening.suffix.trim().split(/\s/u)[0],
        hasBodyLine: offset !== from,
      };
      yield fence;
      opening = null;
    }
    offset += raw.length + 1;
  }
}

/** 仅当一个完整围栏覆盖全部输入时返回其坐标；混合或未闭合文本返回 null。 */
export function singleFence(source: string): MarkdownFence | null {
  for (const fence of scanFences(source)) {
    if (fence.start === 0 && fence.end === source.length) {
      return fence;
    }
    break;
  }
  return null;
}
