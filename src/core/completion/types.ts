import type { CompletionErrorCode } from "./errors";

/** 候选显示文字和可选插入文字；未指定 insertText 时插入 label。 */
export interface CompletionWordEntry {
  readonly label: string;
  readonly insertText?: string;
  readonly detail?: string;
  readonly boost?: number;
}

/** 普通词条可以只传字符串，需要说明或排序权重时传完整条目。 */
export type CompletionWord = string | CompletionWordEntry;

/** 区分随输入触发的查询与用户主动请求的查询。 */
export enum CompletionTrigger {
  Automatic = "automatic",
  Explicit = "explicit",
}

/** 一次查询的正文快照。offset 是 text 内的 UTF-16 光标偏移，不含外层围栏。 */
export interface CompletionContext {
  /** 由调用方分配的编辑会话标识，用于区分不同编辑器发出的请求。 */
  readonly documentId: string;
  /** 由调用方随正文修改递增；只移动光标时仍需另行核对 offset。 */
  readonly revision: number;
  readonly text: string;
  /** 相对本次 text 的 UTF-16 偏移，从 0 到 text.length；不是整篇笔记中的位置。 */
  readonly offset: number;
  readonly language: string;
  readonly trigger: `${CompletionTrigger}`;
  /** 光标移动、输入变化或编辑器卸载时，调用方可取消仍在等待的查询。 */
  readonly signal?: AbortSignal;
}

/** 用户选中后用 insertText 替换正文 UTF-16 区间 [from, to)。 */
export interface CompletionItem {
  /** 候选列表中显示的文字，可以与实际插入内容不同。 */
  readonly label: string;
  /** 替换 text.slice(from, to) 的完整文本，不是仅追加到光标后的后缀。 */
  readonly insertText: string;
  readonly from: number;
  readonly to: number;
  readonly detail?: string;
  /** 排序权重，数值越大越靠前；省略时按 0 处理。 */
  readonly boost?: number;
}

/** 候选及其文档、光标和注册表版本，供调用方在插入前识别过期结果。 */
export interface CompletionResult {
  readonly documentId: string;
  readonly revision: number;
  /** 生成候选时的词表和规则版本，独立于正文 revision；注册表变化后需重新查询。 */
  readonly registryRevision: number;
  readonly offset: number;
  readonly language: string;
  readonly items: readonly CompletionItem[];
  /** 按规则 ID 记录失败。一条规则失败不意味着 items 为空。 */
  readonly failures: readonly CompletionFailure[];
}

/** 单条规则的失败原因；不影响其他规则产生的候选。 */
export interface CompletionFailure {
  readonly ruleId: string;
  readonly message: string;
}

/** 按唯一 ID 注册、在指定语言中匹配前缀的一组词条。 */
export interface CompletionWordList {
  readonly id: string;
  readonly languages: readonly string[];
  readonly words: readonly CompletionWord[];
}

/** 可用正则限定触发位置；words 和动态 complete 回调必须且只能提供一个。 */
export interface CompletionRule {
  readonly id: string;
  /** 适用的语言名，可用语言别名；["*"] 表示匹配所有语言。 */
  readonly languages: readonly string[];
  /** 匹配光标前的当前行，命中片段须在光标处结束。 */
  readonly match?: RegExp;
  readonly words?: readonly CompletionWord[];
  /** 动态返回候选时，替换区间须满足 0 ≤ from ≤ offset ≤ to ≤ text.length。 */
  readonly complete?: (
    context: CompletionContext,
  ) => readonly CompletionItem[] | Promise<readonly CompletionItem[]>;
}

/** 可保存在 JSON 中的规则，正则以 match 和 flags 字符串表示。 */
export interface CompletionRuleConfig extends CompletionWordList {
  readonly match?: string;
  readonly flags?: string;
}

/** 一次替换用户声明的词表和规则，不影响其他插件的注册项。 */
export interface CompletionConfiguration {
  readonly wordLists: readonly CompletionWordList[];
  readonly rules: readonly CompletionRuleConfig[];
}

/** 补全注册表中可查询的条目类别。 */
export enum CompletionRegistrationKind {
  Words = "words",
  Rule = "rule",
}

/** 注册表的只读摘要，不向调用方交出规则回调或内部数据。 */
export interface CompletionRegistration {
  readonly id: string;
  readonly languages: readonly string[];
  readonly kind: `${CompletionRegistrationKind}`;
}

/** 根据正文快照异步查询候选；注册返回专属清理函数，dispose 释放整个引擎。 */
export interface CompletionEngine {
  readonly errorCodes: Readonly<typeof CompletionErrorCode>;
  readonly languages: readonly string[];
  /** 按一次正文快照查询候选；应用前由宿主复核版本与光标。 */
  complete(context: CompletionContext): Promise<CompletionResult>;
  /** 注册唯一 id 的词表，返回仅移除本次注册的清理函数。 */
  registerWords(list: CompletionWordList): () => void;
  /** 替换同 id 的已有词表；旧清理函数不会删除新注册。 */
  replaceWords(list: CompletionWordList): () => void;
  /** 注册唯一 id 的匹配规则，返回清理函数。 */
  registerRule(rule: CompletionRule): () => void;
  /** 替换同 id 的已有规则，返回新注册的清理函数。 */
  replaceRule(rule: CompletionRule): () => void;
  /** 按 id 删除普通注册项，返回是否实际移除。 */
  unregister(id: string): boolean;
  /** 返回当前注册项的只读摘要，不暴露规则回调。 */
  list(): readonly CompletionRegistration[];
  /** 整体替换声明式配置，不移除其他插件通过注册接口添加的项。 */
  configure(configuration: CompletionConfiguration): void;
  /** 读取词表与规则注册版本，与正文 revision 独立。 */
  getRevision(): number;
  /** 监听注册表变化，返回取消订阅函数。 */
  subscribe(listener: () => void): () => void;
  /** 释放该引擎，后续查询和迟到结果均被拒绝。 */
  dispose(): void;
}
