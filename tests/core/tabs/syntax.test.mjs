import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const compiled = await build({
  stdin: {
    contents:
      'export { parseTabs, serializeTabs } from "./core/tabs/syntax"; export { createTabFence } from "./workspace/tabBlocks";',
    resolveDir: fileURLToPath(new URL("../../../src/", import.meta.url)),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { parseTabs, serializeTabs, createTabFence } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64")
);

const backticks = String.fromCharCode(96);

test("标签解析保留正文内部空行，并为无标题标签生成名称", () => {
  const tabs = parseTabs(
    [
      "说明文字",
      "  tab: 简介  ",
      "",
      "第一段",
      "",
      "  缩进正文",
      "  ",
      "tab:   ",
      "",
      "第二段",
      "",
      "tab: 空标签",
    ].join("\r\n"),
  );
  assert.deepEqual(tabs, [
    {
      title: "简介",
      content: "第一段\n\n  缩进正文",
    },
    {
      title: "标签2",
      content: "第二段",
    },
    {
      title: "空标签",
      content: "",
    },
  ]);
  assert.deepEqual(parseTabs("没有标签\n正文中的 tab: 不是声明"), []);
  assert.deepEqual(parseTabs(serializeTabs(tabs)), tabs);
});

for (const marker of [backticks, "~"]) {
  test("内部代码块中的 tab: 不分割标签，围栏标记为 " + marker, () => {
    const code = [
      marker.repeat(4) + "text",
      "tab: code",
      marker.repeat(3),
      "tab: still code",
      marker.repeat(4),
    ].join("\n");
    const tabs = parseTabs("tab: 示例\n" + code + "\n\ntab: 结尾\n完成");
    assert.deepEqual(tabs, [
      {
        title: "示例",
        content: code,
      },
      {
        title: "结尾",
        content: "完成",
      },
    ]);
    const fenced = createTabFence(serializeTabs(tabs), marker, "  ");
    assert.ok(fenced.startsWith("  " + marker.repeat(5) + "tab\n"));
    assert.ok(fenced.endsWith("\n  " + marker.repeat(5)));
  });
}

test("标签分组保留普通 Markdown、多个代码块及代码块之后的正文", () => {
  const content = [
    "## 示例",
    "",
    "这里是 **加粗文字**。",
    "",
    "- 第一项",
    "- 第二项",
    "",
    backticks.repeat(3) + "python",
    'print("hello")',
    backticks.repeat(3),
    "",
    "代码后面的段落包含 tab:，但不是标签声明。",
    "",
    "~~~text",
    "tab: 代码里的声明",
    "~~~",
    "",
    "> 引用内容",
  ].join("\n");
  assert.deepEqual(parseTabs("tab: 示例\n" + content + "\n\ntab: 说明\n最后一段"), [
    {
      title: "示例",
      content,
    },
    {
      title: "说明",
      content: "最后一段",
    },
  ]);
});

test("连续标签与末尾空标签不会因下标推进被跳过", () => {
  assert.deepEqual(parseTabs("tab: 第一页\ntab: 第二页\n内容\ntab:"), [
    {
      title: "第一页",
      content: "",
    },
    {
      title: "第二页",
      content: "内容",
    },
    {
      title: "标签3",
      content: "",
    },
  ]);
});

for (const marker of [backticks, "~"]) {
  test("标签分组正确识别带缩进且更长的结束围栏，标记为 " + marker, () => {
    const otherMarker = marker === backticks ? "~" : backticks;
    const code = [
      "  " + marker.repeat(4) + "text",
      otherMarker.repeat(4),
      "tab: 不同字符不能结束",
      marker.repeat(3),
      "tab: 较短围栏不能结束",
      marker.repeat(4) + "python",
      "tab: 带语言名不能结束",
      "  " + marker.repeat(5) + "  ",
    ].join("\n");
    assert.deepEqual(parseTabs("tab: 示例\n" + code + "\ntab: 下一个\n正文"), [
      {
        title: "示例",
        content: code,
      },
      {
        title: "下一个",
        content: "正文",
      },
    ]);
  });

  test("未闭合围栏内的 tab: 保留到正文末尾，标记为 " + marker, () => {
    const content = [marker.repeat(3) + "text", "正文", "tab: 仍然属于代码块"].join("\n");
    assert.deepEqual(parseTabs("tab: 示例\n" + content), [
      {
        title: "示例",
        content,
      },
    ]);
  });

  test("首个标签之前的代码块不产生标签，标记为 " + marker, () => {
    const preamble = [marker.repeat(3) + "text", "tab: 代码中的声明"].join("\n");
    assert.deepEqual(parseTabs(preamble), []);
    assert.deepEqual(parseTabs(preamble + "\n" + marker.repeat(3) + "\ntab: 真正的标签\n正文"), [
      {
        title: "真正的标签",
        content: "正文",
      },
    ]);
  });
}
