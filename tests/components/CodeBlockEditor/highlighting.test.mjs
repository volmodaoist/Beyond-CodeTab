import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import Prism from "prismjs";
import "prismjs/components/prism-python.js";

const compiled = await build({
  stdin: {
    contents: `
      export { EditorState } from "@codemirror/state";
      export { EditorView, keymap } from "@codemirror/view";
      export { indentUnit } from "@codemirror/language";
      export { codeHighlighting, mixedCodeHighlighting } from "./src/components/CodeBlockEditor/highlighting";
      export { findFencedCodeRanges } from "./src/components/CodeBlockEditor/fencedCodeRanges";
    `,
    resolveDir: fileURLToPath(new URL("../../../", import.meta.url)),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const {
  EditorState,
  EditorView,
  keymap,
  indentUnit,
  codeHighlighting,
  findFencedCodeRanges,
  mixedCodeHighlighting,
} = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64")
);

function tokens(state) {
  const result = [];
  const decorations = state.facet(EditorView.decorations)[0];
  const cursor = decorations.iter();
  while (cursor.value) {
    result.push({
      text: state.doc.sliceString(cursor.from, cursor.to),
      classes: cursor.value.spec.class.split(" "),
    });
    cursor.next();
  }
  return result;
}

test("Python 着色使用预览的分类，Unicode 字符不影响后续 token 偏移", () => {
  const source = '```python\nprint(len("中文😀")) # 注释\n```';
  const state = EditorState.create({
    doc: source,
    extensions: codeHighlighting(Prism, "python").extension,
  });
  const result = tokens(state);
  for (const [text, type] of [
    ["print", "keyword"],
    ["len", "builtin"],
    ['"中文😀"', "string"],
    ["# 注释", "comment"],
  ]) {
    assert.ok(
      result.some((token) => token.text === text && token.classes.includes(type)),
      text,
    );
  }
  assert.equal(state.doc.toString(), source, "着色不修改源文或围栏");
});

test("编辑后按新内容重新着色，不保留旧字符串的颜色", () => {
  const source = '```python\nvalue = "old"\n```';
  let state = EditorState.create({
    doc: source,
    extensions: codeHighlighting(Prism, "python").extension,
  });
  const from = source.indexOf('"old"');
  state = state.update({
    changes: {
      from,
      to: from + '"old"'.length,
      insert: "42",
    },
  }).state;
  assert.ok(tokens(state).some((token) => token.text === "42" && token.classes.includes("number")));
  assert.ok(tokens(state).every((token) => !token.classes.includes("string")));
});

test("JavaScript 模板字符串保留嵌套表达式的 token", () => {
  const source = "```javascript\nconst value = `hello ${name.toUpperCase()}`;\n```";
  const state = EditorState.create({
    doc: source,
    extensions: codeHighlighting(Prism, "javascript").extension,
  });
  const result = tokens(state);
  assert.ok(
    result.some((token) => token.text === "toUpperCase" && token.classes.includes("function")),
  );
  assert.ok(
    result.some(
      (token) => token.text.includes("${name") && token.classes.includes("interpolation"),
    ),
  );
  assert.equal(state.doc.toString(), source);
});

test("未知语言和混合 Markdown 不套用单代码块着色", () => {
  for (const [source, language] of [
    ["```unknown\nprint(1)\n```", "unknown"],
    ["段落\n```python\nprint(1)\n```", "python"],
  ]) {
    const state = EditorState.create({
      doc: source,
      extensions: codeHighlighting(Prism, language).extension,
    });
    assert.deepEqual(tokens(state), []);
    assert.equal(state.doc.toString(), source);
  }
});

test("混合 Markdown 的多个围栏按各自语言着色且不触碰正文", () => {
  const source = [
    "说明段落",
    "```python",
    'value = "中文"',
    "```",
    "中间正文",
    "```unknown",
    "plain = 42",
    "```",
  ].join("\n");
  const state = EditorState.create({
    doc: source,
    extensions: mixedCodeHighlighting(Prism).extension,
  });
  const result = tokens(state);
  assert.ok(result.some((token) => token.text === '"中文"' && token.classes.includes("string")));
  assert.ok(result.every((token) => token.text !== "说明段落" && token.text !== "中间正文"));
  assert.ok(
    result.every((token) => token.text !== "42"),
    "未知语言不添加 Prism 装饰",
  );
  assert.equal(state.doc.toString(), source);
});

test("围栏扫描独立处理别名、波浪围栏和未闭合围栏", () => {
  const source = ["~~~C++ extra", "int value = 1;", "~~~~", "```python", "print('unclosed')"].join(
    "\n",
  );
  const result = findFencedCodeRanges(source);
  assert.equal(result.length, 1);
  assert.equal(result[0].language, "cpp");
  assert.equal(source.slice(result[0].from, result[0].to), "int value = 1;");
});

test("Tab 移动行尾注释，保留代码和反向选区；其他位置交给宿主", () => {
  const code = '    print("# 字符串")  # 说明';
  const source = "```python\n" + code + "\n    # 独立注释\n```";
  const marker = source.indexOf("# 说明");
  const original = EditorState.create({
    doc: source,
    extensions: [codeHighlighting(Prism, "python").extension, indentUnit.of("    ")],
  });
  function pressTab(anchor, head = anchor) {
    let state = original.update({
      selection: {
        anchor,
        head,
      },
    }).state;
    const binding = state
      .facet(keymap)
      .flat()
      .find((binding) => binding.key === "Tab");
    const handled = binding.run({
      state,
      dispatch(spec) {
        state = state.update(spec).state;
      },
    });
    return {
      state,
      handled,
    };
  }
  for (const [anchor, head] of [
    [marker, marker],
    [marker + 4, marker],
    [marker + 2, marker + 2],
  ]) {
    const { state, handled } = pressTab(anchor, head);
    assert.equal(handled, true);
    assert.equal(state.doc.toString(), source.replace("# 说明", "    # 说明"));
    assert.equal(state.selection.main.anchor, anchor + 4);
    assert.equal(state.selection.main.head, head + 4);
  }
  for (const [anchor, head] of [
    [source.indexOf("# 字符串")],
    [source.indexOf("print")],
    [source.indexOf("# 独立")],
    [marker, source.indexOf("# 独立")],
  ]) {
    assert.equal(pressTab(anchor, head).handled, false);
  }
});
