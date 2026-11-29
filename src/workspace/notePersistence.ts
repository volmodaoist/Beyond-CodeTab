import { TabFenceKind } from "../core/tabs/layout";
import type { App, TAbstractFile, TFile } from "obsidian";
import { createTabFence, findTabBlock } from "./tabBlocks";

const TRANSIENT_SAVE_ERROR_CODES = new Set(["EAGAIN", "EBUSY", "EPERM"]);
const SAVE_RETRY_DELAYS = [100, 300, 800] as const;

function filesystemErrorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") {
      return code.toUpperCase();
    }
  }
  if (error instanceof Error) {
    const match = /^(EAGAIN|EBUSY|EPERM):/.exec(error.message);
    return match ? match[1] : null;
  }
  return null;
}

function isTransientSaveError(error: unknown): boolean {
  const code = filesystemErrorCode(error);
  return code !== null && TRANSIENT_SAVE_ERROR_CODES.has(code);
}

function wait(milliseconds: number): Promise<void> {
  // 写回属于 Vault，不属于发起编辑的窗格；弹出窗口关闭后，主窗口仍能完成重试。
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function isMarkdownFile(file: TAbstractFile | null): file is TFile {
  return !!file && "extension" in file && file.extension === "md";
}

/** 仅在原块体仍匹配时更新笔记；nextSource 为 null 表示连同原生锚点移除整块。 */
export async function updateMarkdownSource(
  app: App,
  sourcePath: string,
  expectedLine: number,
  previousSource: string,
  nextSource: string | null,
  kind: TabFenceKind = TabFenceKind.Tabs,
): Promise<void> {
  const file = app.vault.getAbstractFileByPath(sourcePath);
  if (!isMarkdownFile(file)) {
    throw new Error("无法定位当前 Markdown 文件");
  }

  const updateOnce = async (): Promise<void> => {
    // 每次重试都使用新的匹配状态。前一次可能已执行回调但在实际写入时失败，
    // 不能让旧的 replaced=true 掩盖重试时检测到的真实内容冲突。
    let replaced = false;
    const update = (fileContent: string) => {
      // 同一笔记可能有多个 tab 块：先匹配旧内容，再用原行号选取距离最近的那个。
      const block = findTabBlock(fileContent, previousSource, expectedLine, kind);
      if (!block) {
        return fileContent;
      }
      replaced = true;
      // 删除最后一个标签时用 null 明确表示移除整个块，仍使用相同的旧内容冲突检查。
      const replacement =
        nextSource === null
          ? ""
          : createTabFence(nextSource, block.marker, block.indent, block.newline, block.kind);
      const end = nextSource === null ? (block.referenceEnd ?? block.end) : block.end;
      return fileContent.slice(0, block.start) + replacement + fileContent.slice(end);
    };

    if (typeof app.vault.process === "function") {
      // process 在同一次回调里读改写，可降低与 Obsidian 自动保存并发覆盖的风险。
      await app.vault.process(file, update);
    } else {
      // 兼容没有 vault.process 的旧版本 Obsidian。
      const current = await app.vault.read(file);
      const updated = update(current);
      if (updated !== current) {
        await app.vault.modify(file, updated);
      }
    }

    if (!replaced) {
      throw new Error("原标签块已发生变化，请刷新笔记后重试");
    }
  };

  for (let attempt = 0; ; attempt += 1) {
    try {
      await updateOnce();
      return;
    } catch (error) {
      const delay = SAVE_RETRY_DELAYS[attempt];
      if (delay === undefined || !isTransientSaveError(error)) {
        throw error;
      }
      // 坚果云等同步文件系统会在替换/协调文件的极短窗口返回 EPERM 或 EBUSY。
      // 有限退避让该窗口自然结束；同一编辑会话仍复用外层 pendingSave Promise。
      await wait(delay);
    }
  }
}
