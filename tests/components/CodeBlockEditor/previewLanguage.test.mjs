import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const compiled = await build({
  stdin: {
    contents:
      'export { parseTabs, serializeTabs } from "./core/tabs/syntax"; export { normalizePreviewFenceLanguages } from "./components/CodeBlockEditor/previewLanguage";',
    resolveDir: fileURLToPath(new URL("../../../src/", import.meta.url)),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { parseTabs, serializeTabs, normalizePreviewFenceLanguages } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64")
);

const backticks = String.fromCharCode(96);

test("预览语言别名不改变用于保存的标签内容", () => {
  const source = [
    "tab: 语言",
    backticks.repeat(3) + "c++",
    "int main() {}",
    backticks.repeat(3),
    "~~~C# title",
    "class Example {}",
    "~~~",
    "正文 c++ 和 c#",
  ].join("\n");
  const tabs = parseTabs(source);
  const preview = normalizePreviewFenceLanguages(tabs[0].content);
  assert.ok(preview.includes(backticks.repeat(3) + "cpp\n"));
  assert.ok(preview.includes("~~~csharp title\n"));
  assert.ok(preview.includes("正文 c++ 和 c#"));
  assert.equal(serializeTabs(tabs), source);
});
