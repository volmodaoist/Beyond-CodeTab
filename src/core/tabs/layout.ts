/** 围栏类型只决定展示数量，不截断参与保存的标签数据。 */
export type TabFenceKind = "tab" | "tab2";

export function visibleTabCount(kind: TabFenceKind, total: number): number {
  return kind === "tab2" ? Math.min(total, 2) : total;
}
