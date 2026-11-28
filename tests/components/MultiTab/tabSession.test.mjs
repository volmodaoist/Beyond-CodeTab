import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const compiled = await build({
  entryPoints: [
    fileURLToPath(new URL("../../../src/components/MultiTab/tabSession.ts", import.meta.url)),
  ],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { TabSession } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64")
);

const initial = "  tab: A ^a\r\n第一\r\n\r\n  tab: B ^b\r\n第二";

test("保存等待、拒绝与重试只发布一致的源码、版本和选择", async () => {
  const notices = [];
  let reject;
  let attempts = 0;
  const session = new TabSession(
    initial,
    1,
    async (expected, next) => {
      assert.equal(expected, initial);
      assert.equal(next, "tab: A ^a\r\n第一");
      if (++attempts === 1) {
        await new Promise((_, fail) => {
          reject = fail;
        });
      }
    },
    () =>
      notices.push([session.saving, session.revision, session.tabs.length, session.activeIndex]),
  );
  const change = session.prepare([
    {
      type: "remove-tab",
      index: 1,
    },
  ]);
  const pending = session.commit(change);
  assert.equal(session.source, initial);
  reject(new Error("conflict"));
  await assert.rejects(pending, /conflict/);
  assert.equal(session.source, initial);
  await session.commit(change);
  assert.deepEqual(notices, [
    [true, 0, 2, 1],
    [false, 0, 2, 1],
    [true, 0, 2, 1],
    [false, 1, 1, 0],
  ]);
});

test("UI 追加保留旧排版；外部同步按稳定 ID 选页而不回写", async () => {
  let saves = 0;
  const session = new TabSession(
    initial,
    1,
    async () => {
      saves++;
    },
    () => {},
  );
  const tab = {
    title: "C",
    content: "第三",
    id: "c",
  };
  await session.commit(
    session.prepare(
      [
        {
          type: "insert-tab",
          index: 2,
          tab,
        },
      ],
      true,
    ),
  );
  assert.equal(session.source, initial + "\r\n\r\ntab: C ^c\r\n第三");
  assert.equal(session.activeIndex, 2);
  session.sync("tab: 重命名 ^c\n第三\n\ntab: A ^a\n第一");
  assert.equal(session.activeIndex, 0);
  assert.equal(saves, 1);
});
