import { TabOperationType } from "./model";
import { CodeTabError, CodeTabErrorCode } from "./errors";
import type { CodeTabData, CodeTabOperation } from "./model";

/** 一批操作后的标签顺序与选中索引；空组索引为 -1。 */
export interface TabOperationResult {
  tabs: CodeTabData[];
  activeIndex: number;
}

/** 校验结构化输入并复制标签，避免宿主持有会话内部的可变引用。 */
export function copyTab(tab: CodeTabData): CodeTabData {
  if (!tab || typeof tab.title !== "string" || typeof tab.content !== "string") {
    throw new CodeTabError(CodeTabErrorCode.InvalidOperation, "标签必须包含字符串标题和正文");
  }
  if (!tab.title.trim() || /[\r\n]/.test(tab.title)) {
    throw new CodeTabError(CodeTabErrorCode.InvalidOperation, "标签标题不能为空或包含换行");
  }
  if (tab.id !== undefined) {
    if (typeof tab.id !== "string" || !/^[a-zA-Z0-9-]+$/.test(tab.id)) {
      throw new CodeTabError(CodeTabErrorCode.InvalidOperation, "无效的标签引用 ID");
    }
    const result: CodeTabData = {
      id: tab.id,
      title: tab.title,
      content: tab.content,
    };
    return result;
  }
  const result: CodeTabData = {
    title: tab.title,
    content: tab.content,
  };
  return result;
}

function checkIndex(index: number, length: number, insert = false): void {
  if (!Number.isInteger(index) || index < 0 || index >= length + Number(insert)) {
    throw new CodeTabError(CodeTabErrorCode.InvalidOperation, "标签索引无效");
  }
}

/** 全批次只在副本上操作；索引按顺序基于前一次操作后的数组。 */
export function applyTabOperations(
  current: readonly CodeTabData[],
  operations: readonly CodeTabOperation[],
  selected = 0,
): TabOperationResult {
  if (!Array.isArray(operations)) {
    throw new CodeTabError(CodeTabErrorCode.InvalidOperation, "operations 必须是数组");
  }
  const tabs = current.map(copyTab);
  let activeIndex = tabs.length ? selected : -1;
  // Array.isArray 的类型谓词返回可变数组；外部输入仍按公开的只读判别联合逐项校验。
  const batch: readonly CodeTabOperation[] = operations;
  for (const operation of batch) {
    if (!operation || typeof operation !== "object") {
      throw new CodeTabError(CodeTabErrorCode.InvalidOperation, "无效的标签操作");
    }
    switch (operation.type) {
      case `${TabOperationType.Insert}`: {
        checkIndex(operation.index, tabs.length, true);
        const tab = copyTab(operation.tab);
        tabs.splice(operation.index, 0, tab);
        activeIndex = activeIndex < 0 ? 0 : activeIndex + Number(operation.index <= activeIndex);
        break;
      }
      case `${TabOperationType.Replace}`: {
        checkIndex(operation.index, tabs.length);
        const replacement = copyTab(operation.tab);
        const tab: CodeTabData = {
          id: replacement.id ?? tabs[operation.index].id,
          title: replacement.title,
          content: replacement.content,
        };
        tabs[operation.index] = copyTab(tab);
        break;
      }
      case `${TabOperationType.Remove}`: {
        checkIndex(operation.index, tabs.length);
        tabs.splice(operation.index, 1);
        activeIndex -= Number(operation.index < activeIndex);
        activeIndex = Math.min(activeIndex, tabs.length - 1);
        break;
      }
      case `${TabOperationType.Move}`: {
        checkIndex(operation.fromIndex, tabs.length);
        checkIndex(operation.toIndex, tabs.length);
        const moved = tabs.splice(operation.fromIndex, 1)[0];
        tabs.splice(operation.toIndex, 0, moved);
        if (activeIndex === operation.fromIndex) {
          activeIndex = operation.toIndex;
        } else if (operation.fromIndex < activeIndex && operation.toIndex >= activeIndex) {
          activeIndex -= 1;
        } else if (operation.fromIndex > activeIndex && operation.toIndex <= activeIndex) {
          activeIndex += 1;
        }
        break;
      }
      default:
        throw new CodeTabError(CodeTabErrorCode.InvalidOperation, "不支持的标签操作");
    }
  }
  const ids = tabs.flatMap((tab) => (tab.id ? [tab.id] : []));
  if (new Set(ids).size !== ids.length) {
    throw new CodeTabError(CodeTabErrorCode.InvalidOperation, "标签引用 ID 不能重复");
  }
  const result: TabOperationResult = {
    tabs,
    activeIndex,
  };
  return result;
}
