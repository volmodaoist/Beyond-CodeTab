export interface TabData {
  id?: string;
  title: string;
  content: string;
}

export type CodeTabData = Readonly<TabData>;

export type CodeTabOperation =
  | { type: "insert-tab"; index: number; tab: CodeTabData }
  | { type: "replace-tab"; index: number; tab: CodeTabData }
  | { type: "remove-tab"; index: number }
  | { type: "move-tab"; fromIndex: number; toIndex: number };
