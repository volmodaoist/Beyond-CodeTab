import type { CodeTabOperation, TabData } from "../../core/tabs/model";
import { applyTabOperations } from "../../core/tabs/operations";
import { parseTabs, serializeTabs, assertTabStructure } from "../../core/tabs/syntax";
import { normalizeNewlines } from "../../core/markdown/fences";

interface TabChange {
  /** 准备提交的下一份块体；删除最后一页时为 null，让宿主移除整个块。 */
  source: string | null;
  /** 接受该变更后的零基索引，空组在会话内部用 -1 表示，对外快照用 null。 */
  activeIndex: number;
}

type SaveSource = (expected: string, next: string | null) => Promise<void>;

/** 一份已接受的块体。宿主同步不写回，编辑提交只有在保存成功后才接受。 */
export class TabSession {
  tabs: TabData[];
  activeIndex: number;
  revision = 0;
  saving = false;

  constructor(
    public source: string,
    selected: number,
    private readonly save: SaveSource,
    private readonly notify: () => void,
  ) {
    this.tabs = parseTabs(source);
    this.activeIndex = this.clamp(selected);
  }

  private clamp(index: number): number {
    return Math.min(Math.max(0, index), this.tabs.length - 1);
  }

  sync(source: string, selected?: number): void {
    const active = this.tabs[this.activeIndex];
    if (source !== this.source) {
      this.tabs = parseTabs(source);
      this.source = source;
      this.revision += 1;
    }
    // 本地操作已算出选中索引；宿主传来整段新源码时，才需要在新顺序里找回原页。
    let index = this.clamp(selected ?? this.activeIndex);
    if (selected === undefined && active && this.tabs[index] !== active) {
      const match = this.tabs.findIndex((tab) =>
        active.id
          ? tab.id === active.id
          : tab.title === active.title && tab.content === active.content,
      );
      if (match >= 0 && (active.id || this.tabs[index]?.title !== active.title)) {
        index = match;
      }
    }
    this.activeIndex = index;
  }

  prepare(operations: readonly CodeTabOperation[], append = false): TabChange {
    const result = applyTabOperations(this.tabs, operations, this.activeIndex);
    // 加号只追加新页，避免把原有标题缩进和页间空行也重新排版。
    const raw = append
      ? this.source + "\n\n" + serializeTabs(result.tabs.slice(-1))
      : serializeTabs(result.tabs);
    const normalized = normalizeNewlines(raw);
    assertTabStructure(result.tabs, normalized);
    const change: TabChange = {
      source: result.tabs.length
        ? this.source.includes("\r\n")
          ? normalized.replace(/\n/g, "\r\n")
          : normalized
        : null,
      activeIndex: append ? result.tabs.length - 1 : result.activeIndex,
    };
    return change;
  }

  async commit(change: TabChange, keepSelection = false): Promise<void> {
    this.saving = true;
    try {
      this.notify();
      // expected 必须是宿主上次接受的原文（包括 CRLF）。写入被拒绝时不推进 revision。
      await this.save(this.source, change.source);
      // 标题失焦保存期间用户仍可能点到别页；改名不应抢回原来的选择。
      this.sync(change.source ?? "", keepSelection ? this.activeIndex : change.activeIndex);
    } finally {
      this.saving = false;
      this.notify();
    }
  }
}
