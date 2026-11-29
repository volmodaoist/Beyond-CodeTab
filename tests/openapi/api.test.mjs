import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const compiled = await build({
  stdin: {
    contents:
      'export { createCodeTabApi } from "./openapi/api"; export { CodeTabErrorCode } from "./core/tabs/errors";',
    resolveDir: fileURLToPath(new URL("../../src/", import.meta.url)),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { createCodeTabApi, CodeTabErrorCode } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64")
);

test("公开解析与序列化保留嵌套代码块，并返回隔离的快照", () => {
  const api = createCodeTabApi(async () => {
    throw new Error("render not requested");
  }, {});
  const source = "tab: Python\n```python\nprint('tab: kept')\n```\n\ntab: 文档\n正文";
  const parsed = api.parse(source);
  assert.equal(parsed.length, 2);
  assert.ok(Object.isFrozen(parsed[0]));
  assert.equal(api.serialize(parsed), source);
  assert.equal(api.errorCodes.Busy, CodeTabErrorCode.Busy);
  assert.throws(() => api.parse(null), {
    code: CodeTabErrorCode.InvalidOptions,
  });
});

test("结构化输入不能被重新解释为额外标签或标题 ID", () => {
  const api = createCodeTabApi(async () => {}, {});
  for (const tab of [
    {
      title: "标题 ^draft",
      content: "",
    },
    {
      title: "标题",
      content: "a\ntab: 意外",
    },
  ]) {
    assert.throws(() => api.serialize([tab]), {
      code: CodeTabErrorCode.InvalidOperation,
    });
  }
});

test("共享补全只公开查询、订阅、注册及注册者自己的清理函数", () => {
  const removed = [];
  const engine = {
    removed,
    registerWords(list) {
      return () => this.removed.push(list.id);
    },
    dispose() {},
    configure() {},
    unregister() {},
    replaceWords() {},
    replaceRule() {},
  };
  const { completion } = createCodeTabApi(async () => {}, engine);
  const { registerWords } = completion;
  const cleanup = registerWords({
    id: "test:words",
    words: ["sample"],
    languages: ["js"],
  });
  cleanup();
  assert.deepEqual(removed, ["test:words"]);
  for (const method of ["dispose", "configure", "unregister", "replaceWords", "replaceRule"]) {
    assert.equal(method in completion, false);
  }
});
