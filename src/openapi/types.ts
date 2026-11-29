import type { CodeTabData, CodeTabOperation } from "../core/tabs/model";
export type { CodeTabData, CodeTabOperation } from "../core/tabs/model";
import type { Component } from "obsidian";
import type { CompletionEngine } from "../core/completion";
import type { CodeTabErrorCode } from "../core/tabs/errors";

/** 挂载所需的容器和已加载的父组件；source 为块体，sourcePath 仅用于解析链接。 */
export interface CodeTabRenderOptions {
  container: HTMLElement;
  /** 由接入方提供的已加载父组件；它卸载时一并释放标签组。 */
  component: Component;
  /** 宿主的块标识，不是笔记中的 ^块引用；两个容器可用同一 id 独立挂载。 */
  id: string;
  source: string;
  sourcePath: string;
  /** 省略时由 onChange 决定是否可写；没有保存回调时始终只读。 */
  readOnly?: boolean;
  /** expected 是上次接受的完整块体；宿主应先核对再写入 next。null 表示删除整块，拒绝 Promise 会保留旧内容。 */
  onChange?: (expected: string, next: string | null) => Promise<void>;
  /** 仅通知正文编辑的开始和结束，不包含标题改名或删除确认。 */
  onEditingChange?: (editing: boolean) => void;
}

/** 同步宿主已接受的源码或呈现设置；省略字段表示保持原值，不回声保存。 */
export interface CodeTabUpdate {
  source?: string;
  sourcePath?: string;
  readOnly?: boolean;
}

/** 某次通知时已接受的内容和交互状态，不含尚未提交的草稿。 */
export interface CodeTabSnapshot {
  /** 上次接受的块体，不含外层围栏。宿主应以此核对写回，而非重新序列化 tabs。 */
  readonly source: string;
  /** 仅当已接受的 source 改变时递增；切页、移动焦点不改变版本。 */
  readonly revision: number;
  readonly tabs: readonly CodeTabData[];
  /** 当前页在 tabs 中的零基索引；空组为 null。 */
  readonly activeIndex: number | null;
  readonly readOnly: boolean;
  readonly editing: boolean;
  /** 正在等待保存完成；为 false 不表示草稿已提交，也不保证当前可以修改。 */
  readonly saving: boolean;
  readonly rendering: boolean;
}

/** 以读取快照时的版本提交批次，避免按过期索引修改标签。 */
export interface CodeTabApplyOptions {
  /** 取自计算操作索引时的快照。版本不匹配应重新读快照并计算索引，不能只替换版本号。 */
  expectedRevision: number;
}

/** 句柄可聚焦的三个界面区域。 */
export enum TabFocusTarget {
  Tab = "tab",
  Content = "content",
  Editor = "editor",
}

/** 管理单个挂载实例的选择、草稿和事务；不用时释放句柄。 */
export interface CodeTabHandle {
  /** 同步宿主已接受的字段，不触发 onChange。 */
  update(patch: CodeTabUpdate): Promise<void>;
  /** 读取已接受的源码与版本，未提交的编辑不计入其中。 */
  getSnapshot(): CodeTabSnapshot;
  /** 按顺序执行一个批次；版本冲突时拒绝，整批最多提交一次保存。 */
  apply(operations: readonly CodeTabOperation[], options: CodeTabApplyOptions): Promise<void>;
  /** 按当前索引选页，不改变内容版本。 */
  selectTab(index: number): void;
  /** 聚焦选中页的按钮、正文或活动编辑器，默认聚焦按钮。 */
  focus(target?: `${TabFocusTarget}`): void;
  /** 在指定页开始正文编辑；省略索引时使用当前选中页。 */
  startEditing(index?: number): void;
  /** 提交当前正文草稿；保存被拒绝时保留输入供重试。 */
  commit(): Promise<void>;
  /** 丢弃当前草稿并恢复预览；不撤回已开始的写入。 */
  cancel(): Promise<void>;
  /** 订阅当前与后续快照，返回取消订阅函数。 */
  subscribe(listener: (snapshot: CodeTabSnapshot) => void): () => void;
  /** 释放该实例拥有的 DOM 和子组件，不保存未提交草稿。 */
  dispose(): void;
}

/** 借给宿主的查询与注册能力，不包含全局配置和释放权限。 */
export type SharedCompletion = Pick<
  CompletionEngine,
  | "errorCodes"
  | "languages"
  | "complete"
  | "registerWords"
  | "registerRule"
  | "list"
  | "getRevision"
  | "subscribe"
>;

/** 同一插件实例的公共入口：解析块体、序列化标签并创建独立的挂载句柄。 */
export interface CodeTabApi {
  readonly errorCodes: Readonly<typeof CodeTabErrorCode>;
  readonly completion: SharedCompletion;
  readonly capabilities: readonly string[];
  /** 将不含外层围栏的块体解析为隔离的只读标签数组。 */
  parse(source: string): readonly CodeTabData[];
  /** 生成块体文本；无法保持标签数量和身份的输入会被拒绝。 */
  serialize(tabs: readonly CodeTabData[]): string;
  /** 在已加载的父组件下挂载标签组，首批预览就绪后返回句柄。 */
  render(options: CodeTabRenderOptions): Promise<CodeTabHandle>;
}

/** Document 发现事件的 detail；已加载的插件将公共入口写入 api。 */
export interface CodeTabApiRequest {
  api?: CodeTabApi;
}
