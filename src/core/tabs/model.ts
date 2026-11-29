/** 一页可序列化的标题、正文和可选引用 ID；正文不含外层 tab 围栏。 */
export interface TabData {
  /** 标题行末尾 ^ 标记的值（不含 ^）。没有引用时可省略；改名或排序不改变它。 */
  id?: string;
  /** 显示名称，允许重名，不能用作跨文档引用的键。 */
  title: string;
  /** 单页 Markdown，不含 tab: 声明行；页内的代码围栏属于正文。 */
  content: string;
}

/** 公开给宿主的只读标签数据，不用于直接修改活动会话。 */
export type CodeTabData = Readonly<TabData>;

/** 标签事务的动作名；枚举值也是宿主传入的协议字符串。 */
export enum TabOperationType {
  Insert = "insert-tab",
  Replace = "replace-tab",
  Remove = "remove-tab",
  Move = "move-tab",
}

interface InsertTabOperation {
  type: `${TabOperationType.Insert}`;
  /** 插入到该零基索引之前；等于当前页数表示追加。 */
  index: number;
  tab: CodeTabData;
}

interface ReplaceTabOperation {
  type: `${TabOperationType.Replace}`;
  index: number;
  /** 替换标题和正文；省略 id 时沿用被替换页的引用 ID。 */
  tab: CodeTabData;
}

interface RemoveTabOperation {
  type: `${TabOperationType.Remove}`;
  index: number;
}

interface MoveTabOperation {
  type: `${TabOperationType.Move}`;
  fromIndex: number;
  /** 移动完成后的零基索引。例如从 0 移到 2，原首页成为第三页。 */
  toIndex: number;
}

/** 一次按当前索引执行的标签变更；跨插件输入仍接受枚举对应的字符串字面量。 */
export type CodeTabOperation =
  InsertTabOperation | ReplaceTabOperation | RemoveTabOperation | MoveTabOperation;
