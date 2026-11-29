import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const compiled = await build({
  stdin: {
    contents:
      'export { createTabFence, findTabBlock } from "./workspace/tabBlocks"; export { updateMarkdownSource } from "./workspace/notePersistence";',
    resolveDir: fileURLToPath(new URL("../../src/", import.meta.url)),
  },
  // Node 没有 Obsidian 主窗口；仅在这个测试 bundle 内提供同一计时器接口。
  banner: {
    js: "const window = { setTimeout };",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { createTabFence, findTabBlock, updateMarkdownSource } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64")
);

const backticks = String.fromCharCode(96);

function createVault(
  content,
  {
    process = true,
    processErrors = [],
    processAfterUpdateErrors = [],
    modifyErrors = [],
    file = {
      extension: "md",
    },
  } = {},
) {
  let current = content;
  const calls = [];
  const vault = {
    getAbstractFileByPath(path) {
      calls.push(["lookup", path]);
      return file;
    },
    async read(target) {
      assert.equal(target, file);
      calls.push(["read"]);
      return current;
    },
    async modify(target, value) {
      assert.equal(target, file);
      calls.push(["modify"]);
      const error = modifyErrors.shift();
      if (error) {
        throw error;
      }
      current = value;
    },
  };
  if (process) {
    vault.process = async (target, update) => {
      assert.equal(target, file);
      calls.push(["process"]);
      const error = processErrors.shift();
      if (error) {
        throw error;
      }
      const updated = update(current);
      const afterUpdateError = processAfterUpdateErrors.shift();
      if (afterUpdateError) {
        if (typeof afterUpdateError.replacementContent === "string") {
          current = afterUpdateError.replacementContent;
        }
        throw afterUpdateError;
      }
      current = updated;
      return current;
    };
  }
  return {
    app: {
      vault,
    },
    calls,
    content: () => current,
  };
}

for (const newline of ["\n", "\r\n"]) {
  test("多块保存只修改距离原行号最近的匹配块，保留 " + JSON.stringify(newline), async () => {
    const previous = "tab: 相同标题\n旧内容";
    const next = "tab: 相同标题\n新内容";
    const oldBlock = createTabFence(previous, backticks, "", newline);
    const newBlock = createTabFence(next, backticks, "", newline);
    const prefix = ["# 开头", oldBlock, "", "段落", ""].join(newline);
    const suffix = newline + "原样保留结尾" + newline;
    const content = prefix + oldBlock + suffix;
    const line = prefix.split(newline).length - 1;
    const vault = createVault(content);
    // 模拟块之前插入了两行，保存仍按旧内容与最近行号定位。
    assert.equal(findTabBlock(content, previous, line - 2).start, prefix.length);
    await updateMarkdownSource(vault.app, "笔记/示例.md", line - 2, previous, next);
    assert.equal(vault.content(), prefix + newBlock + suffix);
    assert.deepEqual(vault.calls, [["lookup", "笔记/示例.md"], ["process"]]);
  });
}

test("保存保留波浪围栏及缩进，内部新增围栏时扩展外层围栏", async () => {
  const previous = "tab: 示例\n旧内容";
  const next = "tab: 示例\n~~~text\n示例代码\n~~~";
  const vault = createVault("前言\n" + createTabFence(previous, "~", "  ") + "\n后记");
  await updateMarkdownSource(vault.app, "示例.md", 1, previous, next);
  assert.equal(vault.content(), "前言\n  ~~~~tab\n" + next + "\n  ~~~~\n后记");
});

for (const process of [true, false]) {
  test("源内容已被其他编辑修改时拒绝覆盖，vault.process=" + process, async () => {
    const content = createTabFence("tab: 示例\n其他窗格的新内容", backticks, "");
    const vault = createVault(content, {
      process,
    });
    await assert.rejects(
      updateMarkdownSource(vault.app, "示例.md", 0, "tab: 示例\n旧内容", "tab: 示例\n待保存"),
      /原标签块已发生变化/,
    );
    assert.equal(vault.content(), content);
    assert.equal(
      vault.calls.some(([action]) => action === "modify"),
      false,
    );
  });
}

test("旧版 Vault 没有 process 时仍可读改写", async () => {
  const previous = "tab: 示例\n旧内容";
  const next = "tab: 示例\n新内容";
  const vault = createVault(createTabFence(previous, backticks, ""), {
    process: false,
  });
  await updateMarkdownSource(vault.app, "示例.md", 0, previous, next);
  assert.equal(vault.content(), createTabFence(next, backticks, ""));
  assert.deepEqual(vault.calls, [["lookup", "示例.md"], ["read"], ["modify"]]);
});

function filesystemError(code) {
  return Object.assign(new Error(code + ": simulated sync filesystem lock"), {
    code,
  });
}

test("同步文件系统短暂拒绝写入时按退避重试并保留精确替换", async () => {
  const previous = "tab: 示例\n旧内容";
  const next = "tab: 示例\n新内容";
  const vault = createVault(createTabFence(previous, backticks, ""), {
    processErrors: [filesystemError("EPERM"), filesystemError("EBUSY")],
  });
  await updateMarkdownSource(vault.app, "示例.md", 0, previous, next);
  assert.equal(vault.content(), createTabFence(next, backticks, ""));
  assert.deepEqual(vault.calls, [["lookup", "示例.md"], ["process"], ["process"], ["process"]]);
});

test("旧版 Vault 的 modify 短暂失败时也重新读取后重试", async () => {
  const previous = "tab: 示例\n旧内容";
  const next = "tab: 示例\n新内容";
  const vault = createVault(createTabFence(previous, backticks, ""), {
    process: false,
    modifyErrors: [filesystemError("EAGAIN")],
  });
  await updateMarkdownSource(vault.app, "示例.md", 0, previous, next);
  assert.equal(vault.content(), createTabFence(next, backticks, ""));
  assert.deepEqual(vault.calls, [
    ["lookup", "示例.md"],
    ["read"],
    ["modify"],
    ["read"],
    ["modify"],
  ]);
});

test("回调执行后写入失败，重试仍重新检查最新文件内容", async () => {
  const previous = "tab: 示例\n旧内容";
  const next = "tab: 示例\n待保存内容";
  const external = createTabFence("tab: 示例\n外部窗口的新内容", backticks, "");
  const error = filesystemError("EPERM");
  error.replacementContent = external;
  const vault = createVault(createTabFence(previous, backticks, ""), {
    processAfterUpdateErrors: [error],
  });
  await assert.rejects(
    updateMarkdownSource(vault.app, "示例.md", 0, previous, next),
    /原标签块已发生变化/,
  );
  assert.equal(vault.content(), external);
  assert.equal(vault.calls.filter(([action]) => action === "process").length, 2);
});

test("非瞬时错误立即返回，瞬时错误超过次数后保留原文件", async () => {
  const previous = "tab: 示例\n旧内容";
  const next = "tab: 示例\n新内容";
  const permanent = createVault(createTabFence(previous, backticks, ""), {
    processErrors: [filesystemError("EACCES")],
  });
  await assert.rejects(updateMarkdownSource(permanent.app, "示例.md", 0, previous, next), /EACCES/);
  assert.equal(permanent.calls.filter(([action]) => action === "process").length, 1);

  const exhausted = createVault(createTabFence(previous, backticks, ""), {
    processErrors: Array.from(
      {
        length: 4,
      },
      () => filesystemError("EPERM"),
    ),
  });
  await assert.rejects(updateMarkdownSource(exhausted.app, "示例.md", 0, previous, next), /EPERM/);
  assert.equal(exhausted.calls.filter(([action]) => action === "process").length, 4);
  assert.equal(exhausted.content(), createTabFence(previous, backticks, ""));
});

test("文件缺失、目录和非 Markdown 文件不会写入", async () => {
  for (const file of [
    null,
    {
      children: [],
    },
    {
      extension: "png",
    },
  ]) {
    const vault = createVault("未改动", {
      file,
    });
    await assert.rejects(updateMarkdownSource(vault.app, "示例.md", 0, "旧", "新"), /无法定位/);
    assert.equal(vault.content(), "未改动");
    assert.deepEqual(vault.calls, [["lookup", "示例.md"]]);
  }
});

for (const newline of ["\n", "\r\n"]) {
  test("删除整个标签块时只移除目标，并保留其他内容与换行 " + JSON.stringify(newline), async () => {
    const source = "tab: 最后一页\n内容";
    const target = createTabFence(source, "`", "", newline);
    const other = createTabFence("tab: 保留\nuntouched", "`", "", newline);
    const prefix = "前文" + newline;
    const suffix = newline + "后文" + newline + other + newline;
    const vault = createVault(prefix + target + suffix);
    await updateMarkdownSource(vault.app, "Test.md", 1, source, null);
    assert.equal(vault.content(), prefix + suffix);
  });
}

test("删除也必须匹配旧内容，冲突时不移除文件中的块", async () => {
  const content = createTabFence("tab: 最后一页\n其他窗口的新内容", "`", "");
  const vault = createVault(content);
  await assert.rejects(
    updateMarkdownSource(vault.app, "Test.md", 0, "tab: 最后一页\n旧内容", null),
    /已发生变化/,
  );
  assert.equal(vault.content(), content);
});

for (const [outer, inner] of [
  ["\n", "\r\n"],
  ["\r\n", "\n"],
]) {
  test("混合换行只替换目标块，忽略示例围栏中的相同块 " + JSON.stringify(inner), async () => {
    const old = "tab: A\n旧";
    const next = "tab: A\n新";
    const example = "~~~~example" + outer + createTabFence(old, "`", "", outer) + outer + "~~~~";
    const prefix = example + outer + "前文" + outer;
    const suffix = outer + "^group" + inner + "后文";
    const vault = createVault(prefix + createTabFence(old, "`", "", inner) + suffix);
    await updateMarkdownSource(vault.app, "Test.md", 1, old, next);
    assert.equal(vault.content(), prefix + createTabFence(next, "`", "", inner) + suffix);
  });
}

test("相同块体按 tab/tab2 区分，写回保留双栏、CRLF 和锚点", async () => {
  const source = "tab: 左\n正文";
  const next = source + "\n\ntab: 右\n说明";
  const before = createTabFence(source, "~", "  ", "\r\n", "tab2");
  const normal = createTabFence(source, "`", "");
  const vault = createVault(normal + "\n" + before + "\r\n^pair");
  await updateMarkdownSource(vault.app, "Test.md", 0, source, next, "tab2");
  assert.equal(
    vault.content(),
    normal + "\n" + createTabFence(next, "~", "  ", "\r\n", "tab2") + "\r\n^pair",
  );
});
