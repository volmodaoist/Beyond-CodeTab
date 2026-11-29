/** 围栏类型只决定展示数量，不截断参与保存的标签数据。 */
export enum TabFenceKind {
  Tabs = "tab",
  Columns = "tab2",
}

/** 计算应挂载的页数，隐藏页仍保留在原始数据中。 */
export function visibleTabCount(kind: TabFenceKind, total: number): number {
  return kind === TabFenceKind.Columns ? Math.min(total, 2) : total;
}
