import { TabFocusTarget } from "../../openapi/types";
import { TabOperationType } from "../../core/tabs/model";
import { TabFenceKind, visibleTabCount } from "../../core/tabs/layout";
import { Component, Notice, setIcon } from "obsidian";
import type { MarkdownPostProcessorContext, MarkdownRenderChild } from "obsidian";
import type CodeTabPlugin from "../../main";
import type { TabGroupInfo } from "./types";
import type { TabData, CodeTabOperation } from "../../core/tabs/model";
import { CodeTabError, CodeTabErrorCode } from "../../core/tabs/errors";
import type { CodeTabHandle, CodeTabSnapshot, CodeTabUpdate } from "../../openapi/types";
import { normalizeNewlines } from "../../core/markdown/fences";
import { safeId } from "./domId";
import { updateMarkdownSource } from "../../workspace/notePersistence";
import { TabSession } from "./tabSession";
import { renderTabPreview } from "./tabPreview";
import { TabEditor } from "./tabEditor";
import type { TabEditorOptions } from "./tabEditor";
import { attachTabActions } from "./tabActions";
import type { TabActionsOptions } from "./tabActions";
import { findPreviewSourcePosition, previewTargetStartsEditing } from "./previewInteraction";
import { createTabDragController } from "./tabDragController";
import type { TabMoveTarget } from "./tabDragController";
import { createTabView, removeTabView, reorderTabViews, syncTabViews } from "./tabView";
import type { TabView } from "./tabView";
import { createTabToolbar } from "./tabToolbar";
import type { TabToolbarOptions } from "./tabToolbar";
import { createTabReference } from "../../workspace/tabReferences";
import { openTabSource } from "./tabSource";

const EMPTY_CODE_BLOCK = "```text\n\n```";

function getGroupInfo(context: MarkdownPostProcessorContext, element: HTMLElement): TabGroupInfo {
  const section = context.getSectionInfo(element);
  // 行号既用于区分同一文件中的多个 tab 块，也用于保存时选择最接近的匹配项。
  const group: TabGroupInfo = {
    id: context.sourcePath + ":" + (section ? section.lineStart : 0),
    lineStart: section ? section.lineStart : 0,
  };

  return group;
}

/** 外部宿主接管块体的读写；无保存回调时只读。 */
export interface TabGroupHost {
  id: string;
  readOnly: boolean;
  onChange?: (expected: string, source: string | null) => Promise<void>;
  onEditingChange?: (editing: boolean) => void;
}

/** 标签组句柄；ready 在首批预览完成后兑现。 */
export interface TabGroupController extends CodeTabHandle {
  readonly ready: Promise<void>;
}

/** 将块体挂载到容器并返回控制器；原生笔记与外部宿主共用界面，分别提交保存。 */
export function renderTabGroup(
  plugin: CodeTabPlugin,
  component: MarkdownRenderChild,
  element: HTMLElement,
  context: MarkdownPostProcessorContext,
  initialSource: string,
  host?: TabGroupHost,
  kind: TabFenceKind = TabFenceKind.Tabs,
): TabGroupController {
  // source 不含最外层 ```tab fence，只包含各标签的声明和正文。
  const columns = kind === TabFenceKind.Columns;
  let sourcePath = context.sourcePath;
  let readOnly = !!host?.readOnly || (!!host && !host.onChange);
  let disposed = false;
  let updating = false;
  let renderFailed = false;
  let interactions = 0;
  const listeners = new Set<(snapshot: CodeTabSnapshot) => void>();
  let group: TabGroupInfo;
  if (host) {
    const hostedGroup: TabGroupInfo = {
      id: host.id,
      lineStart: 0,
    };
    group = hostedGroup;
  } else {
    group = getGroupInfo(context, element);
  }
  const persistSource = async (expected: string, next: string | null): Promise<void> => {
    assertAlive();
    if (host) {
      if (!host.onChange || readOnly) {
        throw new CodeTabError(CodeTabErrorCode.ReadOnly, "标签组为只读");
      }
      await host.onChange(expected, next);
    } else {
      await updateMarkdownSource(plugin.app, sourcePath, group.lineStart, expected, next, kind);
    }
    assertAlive();
  };
  const session = new TabSession(
    host ? initialSource : normalizeNewlines(initialSource),
    Math.min(plugin.activeTabs.get(group.id) ?? 0, columns ? 1 : Infinity),
    persistSource,
    notify,
  );
  const visibleTabs = () => session.tabs.slice(0, visibleTabCount(kind, session.tabs.length));
  const atCapacity = () => columns && session.tabs.length >= 2;
  const initialPreviews: Promise<void>[] = [];
  let initializing = true;

  element.empty();
  element.addClass("code-tab");
  element.classList.toggle("code-tab--columns", columns);
  component.register(plugin.attachTabTheme(element));
  // 测试标识描述组件用途；同页多个标签组由父容器限定范围，不占用全局 DOM id。
  element.setAttribute("data-testid", "code-tab-group");

  const empty = element.ownerDocument.createElement("div");
  empty.className = "code-tab__empty";
  empty.textContent = "未找到标签。请使用 tab: 标题 声明标签。";
  element.appendChild(empty);

  const groupSuffix = safeId(group.id);
  const header = element.ownerDocument.createElement("div");
  header.className = "code-tab__header";
  element.appendChild(header);
  const tabList = element.ownerDocument.createElement("div");
  tabList.className = "code-tab__list";
  tabList.setAttribute("data-testid", "code-tab-list");
  tabList.setAttribute("role", columns ? "group" : "tablist");
  header.appendChild(tabList);

  const addButton = element.ownerDocument.createElement("button");
  addButton.className = "code-tab__add";
  addButton.type = "button";
  addButton.setAttribute("data-testid", "code-tab-add");
  // SVG 图标使用与标签相同的居中布局，避免文本 + 的字体基线造成视觉下沉。
  setIcon(addButton, "plus");
  addButton.setAttribute("aria-label", "新增标签");
  addButton.title = "新增标签";
  if (!readOnly) {
    tabList.appendChild(addButton);
  }

  const panels = element.ownerDocument.createElement("div");
  panels.className = "code-tab__panels";
  element.appendChild(panels);

  const views: TabView[] = [];
  // 只在当前笔记打开期间记住选中的标签，不向 Markdown 写入额外状态。
  let editingIndex = -1;
  let changingTabs = false;
  // 新增标签可先等待当前编辑保存；与鼠标移出共享同一次保存，避免并发覆盖。
  let saveCurrentEditor: (() => Promise<boolean>) | null = null;
  let cancelCurrentEditor: (() => Promise<void>) | null = null;
  let editorSession: TabEditor | null = null;
  let lastEditError: unknown;
  let registeredController: TabGroupController | null = null;
  const toolbarOptions: TabToolbarOptions = {
    owner: component,
    header,
    onCopy: async () => {
      try {
        assertAlive();
        const tab = session.tabs[session.activeIndex];
        if (!tab) {
          return;
        }
        const content = editorSession?.getValue() ?? tab.content;
        const clipboard = element.ownerDocument.defaultView?.navigator.clipboard;
        if (!clipboard) {
          throw new Error("当前窗口无法访问剪贴板");
        }
        await clipboard.writeText(content);
        new Notice("已复制当前标签完整内容");
      } catch (error) {
        new Notice(error instanceof Error ? error.message : "复制失败");
      }
    },
    onReference: host
      ? undefined
      : async () => {
          if (
            disposed ||
            readOnly ||
            changingTabs ||
            updating ||
            interactions ||
            session.saving ||
            initializing
          ) {
            return;
          }
          changingTabs = true;
          try {
            if (saveCurrentEditor && !(await saveCurrentEditor())) {
              return;
            }
            assertAlive();
            const selected = session.activeIndex;
            const reference = await createTabReference(
              plugin.app,
              sourcePath,
              group.lineStart,
              session.source,
              selected,
              kind,
            );
            if (!disposed) {
              session.sync(reference.source, session.activeIndex);
              notify();
            }
            const clipboard = element.ownerDocument.defaultView?.navigator.clipboard;
            if (!clipboard) {
              throw new Error("当前窗口无法访问剪贴板");
            }
            await clipboard.writeText(reference.link);
            new Notice("已复制当前标签引用");
          } catch (error) {
            new Notice(error instanceof Error ? error.message : "引用创建失败");
          } finally {
            changingTabs = false;
            notify();
          }
        },
    onEditSource: host
      ? undefined
      : async () => {
          if (
            disposed ||
            readOnly ||
            changingTabs ||
            updating ||
            session.saving ||
            interactions ||
            initializing
          ) {
            return;
          }
          changingTabs = true;
          try {
            if (saveCurrentEditor && !(await saveCurrentEditor())) {
              return;
            }
            assertAlive();
            await openTabSource(
              plugin.app,
              element,
              sourcePath,
              session.source,
              group.lineStart,
              kind,
            );
          } catch (error) {
            new Notice(error instanceof Error ? error.message : "无法打开标签组源码");
          } finally {
            changingTabs = false;
            notify();
          }
        },
  };
  const toolbar = createTabToolbar(toolbarOptions);
  const hasTitleInput = () => !!tabList.querySelector(".code-tab__rename-input");
  component.register(dispose);

  const activate = (index: number, focus = false, rememberSelection = true) => {
    if (disposed || index < 0 || index >= views.length) {
      return;
    }
    // 编辑中不允许直接切换标签，否则鼠标点击会先销毁当前编辑器并丢失未保存内容。
    if (editingIndex >= 0 && editingIndex !== index) {
      return;
    }

    session.activeIndex = index;
    if (rememberSelection) {
      plugin.activeTabs.set(group.id, index);
    }

    syncTabViews(views, index, groupSuffix, columns);
    notify();

    if (focus && !disposed) {
      views[index].button.focus();
    }
  };

  const renderPanel = async (index: number) => {
    const view = views[index];
    if (disposed || !view) {
      return;
    }
    const panel = view.panel;
    view.rendering = true;
    notify();
    if (disposed) {
      return;
    }
    view.highlighting = null;
    let preview: Component | null = null;
    try {
      panel.empty();
      // 每次预览都有独立生命周期。切换到编辑或重新渲染时，旧嵌入的监听器与子组件一并释放。
      const previousPreview = view.preview;
      if (previousPreview) {
        view.component.removeChild(previousPreview);
      }
      preview = view.component.addChild(new Component());
      view.preview = preview;
      const highlighting = await renderTabPreview(
        plugin,
        preview,
        panel,
        sourcePath,
        session.tabs[index].content,
        group.id + ":" + index,
        () => !disposed && view.preview === preview,
      );
      if (!disposed && view.preview === preview && highlighting) {
        view.highlighting = highlighting;
      }
    } catch (error) {
      if (!disposed && (!preview || view.preview === preview)) {
        renderFailed = true;
      }
      throw error;
    } finally {
      if (!disposed && (!preview || view.preview === preview)) {
        // 预览完成后才解锁高度，避免卸载编辑器到异步渲染完成之间先塌陷、再撑开。
        panel.classList.remove("is-editing", "is-restoring");
        panel.style.removeProperty("--code-tab-restore-height");
        view.rendering = false;
        notify();
      }
    }
  };

  const startEditing = (index: number, click: MouseEvent) => {
    if (disposed || readOnly || index < 0 || index >= views.length) {
      return;
    }
    // 一个标签组同时只编辑一个页面。编辑器负责输入，标签组统一负责写回和状态切换。
    if (editingIndex >= 0 || changingTabs || views[index].rendering) {
      return;
    }
    activate(index);
    editingIndex = index;
    notifyEditing(true);
    if (disposed) {
      return;
    }
    element.addClass("is-editing");
    const view = views[index];
    const panel = view.panel;
    // 原生编辑器初始化会同步测量布局。先保留高度，防止清空长表格时整页短暂变短、
    // 浏览器把已有 scrollTop 裁到 0；初始化完成即释放，后续输入仍自然增高或收缩。
    panel.style.setProperty(
      "--code-tab-restore-height",
      panel.getBoundingClientRect().height + "px",
    );
    panel.addClass("is-restoring");
    const originalContent = session.tabs[index].content;
    const clickTarget = click.target as Element | null;
    const initialSelection = clickTarget
      ? findPreviewSourcePosition(panel, clickTarget, originalContent)
      : null;
    const preview = view.preview;
    if (preview) {
      view.component.removeChild(preview);
    }
    view.preview = null;
    panel.empty();
    panel.addClass("is-editing");
    let saving = false;
    let pendingSave: Promise<boolean> | null = null;

    const restoreEditor = async () => {
      if (disposed) {
        return;
      }
      // 仅在切回异步预览期间保持当前高度，编辑过程中仍按内容自然增高或收缩。
      panel.style.setProperty(
        "--code-tab-restore-height",
        panel.getBoundingClientRect().height + "px",
      );
      panel.classList.add("is-restoring");
      view.component.removeChild(editor);
      try {
        if (panel.isConnected) {
          await renderPanel(index);
        }
      } finally {
        if (!disposed) {
          editingIndex = -1;
          saveCurrentEditor = null;
          cancelCurrentEditor = null;
          editorSession = null;
          element.removeClass("is-editing");
          notifyEditing(false);
        }
      }
    };

    let pendingLeave: Promise<void> | null = null;
    const leaveEditor = (): Promise<void> => {
      pendingLeave ??= restoreEditor();
      return pendingLeave;
    };

    const cancel = async () => {
      // 保存开始后不允许取消，避免两个异步操作同时释放会话；平时 Esc 不写文件。
      if (!saving) {
        await leaveEditor();
      }
    };

    const persistEdit = async (): Promise<boolean> => {
      if (disposed || editingIndex !== index || saving) {
        return false;
      }
      saving = true;
      let restoring = false;
      try {
        const nextContent = editor.getValue().replace(/^\n+|\n+$/g, "");
        if (nextContent !== originalContent) {
          // 创建新数组，只有安全回写成功后才更新内存。失败时保留编辑器和原始匹配依据。
          const tab: TabData = {
            ...session.tabs[index],
            content: nextContent,
          };
          const operation: CodeTabOperation = {
            type: TabOperationType.Replace,
            index,
            tab,
          };
          await session.commit(session.prepare([operation]));
        }
        restoring = true;
        await leaveEditor();
        return true;
      } catch (error) {
        if (disposed) {
          return false;
        }
        lastEditError = restoring
          ? new CodeTabError(CodeTabErrorCode.RenderFailed, "草稿已接受，预览恢复未完成", error)
          : error;
        console.error("Beyond-CodeTab: failed to save tab content", error);
        new Notice(error instanceof Error ? error.message : "标签内容保存失败", 5000);
        saving = false;
        return false;
      }
    };

    const save = (): Promise<boolean> => {
      // 鼠标移出、快捷键和新增按钮共享同一次保存，不重复写入文件。
      if (!pendingSave) {
        pendingSave = persistEdit().finally(() => {
          pendingSave = null;
        });
      }
      return pendingSave;
    };
    const options: TabEditorOptions = {
      app: plugin.app,
      panel,
      sourcePath,
      source: originalContent,
      highlighting: view.highlighting,
      click,
      initialSelection,
      addButton,
      toolbar: toolbar.element,
      onSave: save,
      onCancel: cancel,
      completion: plugin.completion,
    };
    const editor = view.component.addChild(new TabEditor(options));
    saveCurrentEditor = save;
    cancelCurrentEditor = cancel;
    editorSession = editor;
  };

  function titleOperation(index: number, title: string | null): CodeTabOperation {
    if (title === null) {
      const operation: CodeTabOperation = {
        type: TabOperationType.Remove,
        index,
      };
      return operation;
    }
    const tab: TabData = {
      ...session.tabs[index],
      title,
    };
    const operation: CodeTabOperation = {
      type: TabOperationType.Replace,
      index,
      tab,
    };
    return operation;
  }

  /** title 为 null 表示删除；其余情况只替换标题，正文保持原样。 */
  const changeTab = async (index: number, title: string | null): Promise<boolean> => {
    if (disposed || readOnly || changingTabs || index < 0 || index >= session.tabs.length) {
      return false;
    }
    changingTabs = true;
    addButton.disabled = true;
    const previousIndex = session.activeIndex;
    try {
      if (saveCurrentEditor && !(await saveCurrentEditor())) {
        return false;
      }
      const operation = titleOperation(index, title);
      const change = session.prepare([operation]);
      const nextIndex = change.activeIndex;
      // 先记住选择，以便宿主因文件变化重建组件后仍选中同一个剩余标签。
      if (nextIndex < 0) {
        plugin.activeTabs.delete(group.id);
      } else {
        plugin.activeTabs.set(group.id, nextIndex);
      }
      await session.commit(change, title !== null);
      if (title === null) {
        const removed = views.splice(index, 1)[0];
        removeTabView(component, removed);
        if (columns && views.length < visibleTabCount(kind, session.tabs.length)) {
          createTabElements(session.tabs[views.length], views.length);
        }
        addButton.hidden = atCapacity();
      } else {
        views[index].button.textContent = title;
      }
      if (!session.tabs.length) {
        if (host) {
          syncEmptyState();
        } else {
          element.remove();
        }
      } else if (element.isConnected) {
        // 标题失焦保存期间，用户可能已点了另一页；重命名不能把选择切回去。
        activate(title === null ? nextIndex : session.activeIndex);
      }
      return true;
    } catch (error) {
      if (disposed) {
        return false;
      }
      plugin.activeTabs.set(group.id, previousIndex);
      console.error("Beyond-CodeTab: failed to change tab", error);
      new Notice(error instanceof Error ? error.message : "标签修改失败", 5000);
      return false;
    } finally {
      changingTabs = false;
      if (!disposed) {
        addButton.disabled = false;
        notify();
      }
    }
  };

  const moveTab = async (view: TabView, target: TabMoveTarget): Promise<boolean> => {
    const fromIndex = views.indexOf(view);
    const targetIndex = views.indexOf(target.view);
    if (
      disposed ||
      readOnly ||
      changingTabs ||
      editingIndex >= 0 ||
      hasTitleInput() ||
      fromIndex < 0 ||
      targetIndex < 0
    ) {
      return false;
    }

    let nextIndex = targetIndex + (target.after ? 1 : 0);
    if (nextIndex > fromIndex) {
      nextIndex -= 1;
    }
    if (nextIndex === fromIndex) {
      return true;
    }

    changingTabs = true;
    addButton.disabled = true;
    const previousIndex = session.activeIndex;
    const operation: CodeTabOperation = {
      type: TabOperationType.Move,
      fromIndex,
      toIndex: nextIndex,
    };
    const nextViews = views.slice();
    const movedView = nextViews.splice(fromIndex, 1)[0];
    nextViews.splice(nextIndex, 0, movedView);
    try {
      const change = session.prepare([operation]);
      const nextActiveIndex = change.activeIndex;
      plugin.activeTabs.set(group.id, nextActiveIndex);
      await session.commit(change);
      if (element.isConnected) {
        views.splice(0, views.length, ...nextViews);
        reorderTabViews(views, tabList, addButton, panels);
        activate(nextActiveIndex);
        const scrollOptions: ScrollIntoViewOptions = {
          block: "nearest",
          inline: "nearest",
        };
        view.button.scrollIntoView(scrollOptions);
      }
      return true;
    } catch (error) {
      if (disposed) {
        return false;
      }
      plugin.activeTabs.set(group.id, previousIndex);
      console.error("Beyond-CodeTab: failed to move tab", error);
      new Notice(error instanceof Error ? error.message : "标签排序失败", 5000);
      return false;
    } finally {
      changingTabs = false;
      if (!disposed) {
        addButton.disabled = false;
        notify();
      }
    }
  };

  const dragOptions: Parameters<typeof createTabDragController>[0] = {
    views,
    canStart: () =>
      !disposed &&
      !readOnly &&
      !updating &&
      !changingTabs &&
      editingIndex < 0 &&
      !hasTitleInput() &&
      session.tabs.length >= 2,
    getLabel: (view) => session.tabs[views.indexOf(view)]?.title || "",
    onMove: moveTab,
  };
  const dragController = createTabDragController(dragOptions);

  const createTabElements = (tab: TabData, index: number) => {
    const viewOptions: Parameters<typeof createTabView>[0] = {
      owner: component,
      tabList,
      addButton: readOnly ? null : addButton,
      panels,
      groupSuffix,
      index,
      title: tab.title,
    };
    const view = createTabView(viewOptions);
    const button = view.button;
    if (readOnly) {
      button.draggable = false;
    }
    if (columns) {
      button.removeAttribute("role");
      view.panel.setAttribute("role", "region");
    }
    const panel = view.panel;
    const tabComponent = view.component;
    views.push(view);
    tabComponent.registerDomEvent(button, "click", () => activate(views.indexOf(view)));
    tabComponent.registerDomEvent(button, "keydown", (event) => {
      // 使用 WAI-ARIA tabs 常见键位，鼠标之外也能完整切换标签。
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        return;
      }
      event.preventDefault();

      let next = session.activeIndex;
      if (event.key === "ArrowLeft") {
        next = (session.activeIndex - 1 + views.length) % views.length;
      }
      if (event.key === "ArrowRight") {
        next = (session.activeIndex + 1) % views.length;
      }
      if (event.key === "Home") {
        next = 0;
      }
      if (event.key === "End") {
        next = views.length - 1;
      }
      activate(next, true);
    });
    dragController.attach(tabComponent, view);
    const actions: TabActionsOptions = {
      app: plugin.app,
      component: tabComponent,
      button,
      canStart: () => !disposed && !readOnly && !updating && !changingTabs && editingIndex < 0,
      onInteractionChange: (active) => {
        interactions += active ? 1 : -1;
        notify();
      },
      isLastTab: () => session.tabs.length === 1,
      onRename: (title) => changeTab(views.indexOf(view), title),
      onDelete: () => changeTab(views.indexOf(view), null),
    };
    attachTabActions(actions);
    if (host && !readOnly) {
      panel.setAttribute("data-codeblock-interactive", "true");
    }
    if (host) {
      button.setAttribute("data-codeblock-interactive", "true");
    }
    const rendered = renderPanel(index);
    if (initializing) {
      initialPreviews.push(rendered);
    } else {
      void rendered.catch((error: unknown) =>
        console.error("Beyond-CodeTab: preview failed", error),
      );
    }
    tabComponent.registerDomEvent(panel, "mousedown", (event) => {
      const target = event.target as Element | null;
      if (!readOnly && editingIndex < 0 && target && previewTargetStartsEditing(target)) {
        // 实时预览外层也是 CodeMirror。先截断 mousedown，避免宿主把整个 tab 围栏选中
        // 或重建处理器，随后 click 才能稳定地交给当前 Beyond-CodeTab。
        event.stopPropagation();
      }
    });
    tabComponent.registerDomEvent(panel, "click", (event) => {
      if (disposed || readOnly || editingIndex >= 0) {
        return;
      }
      // Obsidian 会给代码块附加复制/源码按钮。点击源码按钮时也进入编辑，
      // 但普通链接和表单控件仍保留它们原本的行为。
      const target = event.target as Element | null;
      if (!target) {
        return;
      }
      if (!previewTargetStartsEditing(target)) {
        return;
      }
      // startEditing 会同步替换预览 DOM；不能再让同一次 click 冒泡到外层编辑器。
      event.preventDefault();
      event.stopPropagation();
      startEditing(views.indexOf(view), event);
    });
    return rendered;
  };

  component.registerDomEvent(addButton, "click", async () => {
    if (disposed || readOnly || updating || changingTabs || atCapacity()) {
      return;
    }
    changingTabs = true;
    addButton.disabled = true;
    const previousIndex = session.activeIndex;
    try {
      if (saveCurrentEditor && !(await saveCurrentEditor())) {
        return;
      }
      // 默认标题避开已有同名标签；空代码块可立即输入，并通过语言框选择着色方式。
      let number = session.tabs.length + 1;
      while (session.tabs.some((tab) => tab.title === "标签" + number)) {
        number += 1;
      }
      const tab: TabData = {
        title: "标签" + number,
        content: EMPTY_CODE_BLOCK,
      };
      const index = session.tabs.length;
      // 只在原 source 后追加，保留原标签的格式；仍使用带旧内容检查的安全回写。
      const operation: CodeTabOperation = {
        type: TabOperationType.Insert,
        index,
        tab,
      };
      const change = session.prepare([operation], true);
      plugin.activeTabs.set(group.id, index);
      await session.commit(change);
      syncEmptyState();
      if (element.isConnected) {
        createTabElements(tab, index);
        activate(index, true);
        const scrollOptions: ScrollIntoViewOptions = {
          block: "nearest",
          inline: "nearest",
        };
        views[index].button.scrollIntoView(scrollOptions);
      }
    } catch (error) {
      if (disposed) {
        return false;
      }
      plugin.activeTabs.set(group.id, previousIndex);
      console.error("Beyond-CodeTab: failed to add tab", error);
      new Notice(error instanceof Error ? error.message : "新增标签失败", 5000);
    } finally {
      changingTabs = false;
      if (!disposed) {
        addButton.disabled = false;
        notify();
      }
    }
  });

  function assertAlive(): void {
    if (disposed) {
      throw new CodeTabError(CodeTabErrorCode.Disposed, "标签组已释放");
    }
  }

  function assertIdle(): void {
    assertAlive();
    if (
      initializing ||
      updating ||
      changingTabs ||
      session.saving ||
      interactions > 0 ||
      editingIndex >= 0 ||
      hasTitleInput() ||
      views.some((view) => view.rendering)
    ) {
      throw new CodeTabError(CodeTabErrorCode.Busy, "标签组正在编辑、保存或渲染，请稍后重试");
    }
  }

  function getSnapshot(): CodeTabSnapshot {
    assertAlive();
    const data = session.tabs.map((tab) => {
      const copy: TabData = {
        title: tab.title,
        content: tab.content,
      };
      if (tab.id) {
        copy.id = tab.id;
      }
      return Object.freeze(copy);
    });
    const snapshot: CodeTabSnapshot = {
      source: session.source,
      revision: session.revision,
      tabs: Object.freeze(data),
      activeIndex: session.tabs.length ? session.activeIndex : null,
      readOnly,
      editing: editingIndex >= 0,
      saving: session.saving,
      rendering: initializing || updating || views.some((view) => view.rendering),
    };
    return Object.freeze(snapshot);
  }

  function notify(): void {
    if (disposed || !listeners.size) {
      return;
    }
    const snapshot = getSnapshot();
    for (const listener of listeners) {
      try {
        listener(snapshot);
      } catch (error) {
        console.error("Beyond-CodeTab: state listener failed", error);
      }
    }
  }

  function notifyEditing(editing: boolean): void {
    try {
      host?.onEditingChange?.(editing);
    } catch (error) {
      console.error("Beyond-CodeTab: editing listener failed", error);
    }
    notify();
  }

  function syncEmptyState(): void {
    empty.hidden = session.tabs.length > 0;
    addButton.hidden = atCapacity();
    tabList.hidden = !columns && !session.tabs.length;
    header.hidden = tabList.hidden;
    if (toolbar.edit) {
      toolbar.edit.hidden = readOnly;
    }
    if (toolbar.reference) {
      toolbar.reference.hidden = readOnly || !session.tabs.length;
    }
    toolbar.copy.hidden = !session.tabs.length;
    panels.hidden = !session.tabs.length;
    if (readOnly) {
      addButton.remove();
    } else if (addButton.parentElement !== tabList) {
      tabList.appendChild(addButton);
    }
    for (const view of views) {
      view.button.draggable = !readOnly;
      if (host && !readOnly) {
        view.panel.setAttribute("data-codeblock-interactive", "true");
      } else {
        view.panel.removeAttribute("data-codeblock-interactive");
      }
    }
  }

  async function syncContents(
    nextSource: string,
    path: string,
    nextReadOnly: boolean,
    previous = session.tabs,
  ): Promise<void> {
    assertAlive();
    const focused = element.ownerDocument.activeElement;
    const hadTabFocus = views.some((view) => view.button === focused);
    const pathChanged = sourcePath !== path;
    session.sync(nextSource);
    sourcePath = path;
    readOnly = nextReadOnly;
    const nextIndex = session.activeIndex;
    while (views.length > visibleTabCount(kind, session.tabs.length)) {
      const view = views.pop();
      if (view) {
        removeTabView(component, view);
      }
    }
    syncEmptyState();
    const pending: Promise<void>[] = [];
    const retry = renderFailed;
    renderFailed = false;
    visibleTabs().forEach((tab, index) => {
      const view = views[index];
      if (!view) {
        pending.push(createTabElements(tab, index));
      } else {
        view.button.textContent = tab.title;
        if (pathChanged || retry || previous[index]?.content !== tab.content) {
          pending.push(renderPanel(index));
        }
      }
    });
    syncEmptyState();
    activate(nextIndex, hadTabFocus);
    await Promise.all(pending);
    assertAlive();
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    const targets = plugin.referenceTargets?.get(group.id);
    if (targets && registeredController) {
      for (const target of targets) {
        if (target === registeredController) {
          targets.delete(target);
        }
      }
      if (!targets.size) {
        plugin.referenceTargets.delete(group.id);
      }
    }
    listeners.clear();
    if (editingIndex >= 0) {
      notifyEditing(false);
    }
    if (host) {
      plugin.activeTabs.delete(group.id);
      for (const key of plugin.activeFrames.keys()) {
        if (key.startsWith(group.id + ":")) {
          plugin.activeFrames.delete(key);
        }
      }
    }
    component.unload();
    element.empty();
    element.classList.remove("code-tab", "code-tab--columns", "is-editing");
    element.removeAttribute("data-testid");
  }

  visibleTabs().forEach(createTabElements);
  syncEmptyState();

  // 初始化只显示当前可用的标签，不覆盖已经记录的选择。保存后紧接新增时，
  // 宿主可能先用旧的标签数量重建一次；不能用这次临时的截断索引覆盖新标签索引。
  activate(session.activeIndex, false, false);
  const ready = Promise.all(initialPreviews).then(() => {
    assertAlive();
    initializing = false;
    notify();
  });
  const controller: TabGroupController = {
    ready,
    getSnapshot,
    update: async (patch: CodeTabUpdate) => {
      assertAlive();
      if (
        !patch ||
        typeof patch !== "object" ||
        (patch.source !== undefined && typeof patch.source !== "string") ||
        (patch.sourcePath !== undefined && typeof patch.sourcePath !== "string") ||
        (patch.readOnly !== undefined && typeof patch.readOnly !== "boolean")
      ) {
        throw new CodeTabError(CodeTabErrorCode.InvalidOptions, "无效的更新参数");
      }
      const nextSource =
        patch.source === undefined
          ? session.source
          : host
            ? patch.source
            : normalizeNewlines(patch.source);
      const nextPath = patch.sourcePath ?? sourcePath;
      const nextReadOnly = host
        ? (patch.readOnly ?? readOnly) || !host.onChange
        : (patch.readOnly ?? readOnly);
      if (
        nextSource === session.source &&
        nextPath === sourcePath &&
        nextReadOnly === readOnly &&
        !renderFailed
      ) {
        return;
      }
      assertIdle();
      updating = true;
      notify();
      try {
        await syncContents(nextSource, nextPath, nextReadOnly);
      } catch (error) {
        if (disposed) {
          throw new CodeTabError(CodeTabErrorCode.Disposed, "标签组已释放", error);
        }
        throw new CodeTabError(CodeTabErrorCode.RenderFailed, "更新预览失败", error);
      } finally {
        updating = false;
        notify();
      }
    },
    apply: async (operations, options) => {
      assertIdle();
      if (readOnly) {
        throw new CodeTabError(CodeTabErrorCode.ReadOnly, "标签组为只读");
      }
      if (!options || options.expectedRevision !== session.revision) {
        throw new CodeTabError(CodeTabErrorCode.RevisionMismatch, "内容版本已变化，请重新读取快照");
      }
      if (!Array.isArray(operations)) {
        throw new CodeTabError(CodeTabErrorCode.InvalidOperation, "operations 必须是数组");
      }
      if (!operations.length) {
        return;
      }
      // commit 会换掉会话里的标签数组；保留旧数组，才能判断哪些已挂载的面板需要重画。
      const previous = session.tabs;
      const change = session.prepare(operations);
      if (change.source === session.source) {
        return;
      }
      changingTabs = true;
      notify();
      try {
        try {
          await session.commit(change);
          assertAlive();
        } catch (error) {
          if (disposed) {
            throw new CodeTabError(CodeTabErrorCode.Disposed, "标签组已释放", error);
          }
          throw new CodeTabError(CodeTabErrorCode.CommitFailed, "宿主未接受标签修改", error);
        }
        // 到这里宿主已经保存成功。预览失败只能重试渲染，不能再次提交同一批操作。
        try {
          await syncContents(session.source, sourcePath, readOnly, previous);
        } catch (error) {
          throw new CodeTabError(
            disposed ? CodeTabErrorCode.Disposed : CodeTabErrorCode.RenderFailed,
            "提交已接受，预览更新未完成",
            error,
          );
        }
      } finally {
        changingTabs = false;
        notify();
      }
    },
    selectTab: (index) => {
      assertIdle();
      if (!Number.isInteger(index) || index < 0 || index >= session.tabs.length) {
        throw new CodeTabError(CodeTabErrorCode.InvalidOptions, "标签索引无效");
      }
      activate(index);
    },
    focus: (target = TabFocusTarget.Tab) => {
      assertAlive();
      if (target === TabFocusTarget.Editor) {
        if (!editorSession) {
          throw new CodeTabError(CodeTabErrorCode.InvalidOptions, "没有活动编辑器");
        }
        editorSession.focus();
      } else if (target === TabFocusTarget.Content) {
        const panel = views[session.activeIndex]?.panel;
        if (panel) {
          panel.tabIndex = -1;
          panel.focus();
        }
      } else if (target === TabFocusTarget.Tab) {
        views[session.activeIndex]?.button.focus();
      } else {
        throw new CodeTabError(CodeTabErrorCode.InvalidOptions, "无效的焦点目标");
      }
    },
    startEditing: (index = session.activeIndex) => {
      assertIdle();
      if (readOnly) {
        throw new CodeTabError(CodeTabErrorCode.ReadOnly, "标签组为只读");
      }
      if (!Number.isInteger(index) || index < 0 || index >= views.length) {
        throw new CodeTabError(CodeTabErrorCode.InvalidOptions, "标签索引无效");
      }
      const win = element.ownerDocument.defaultView;
      if (!win) {
        throw new CodeTabError(CodeTabErrorCode.InvalidOptions, "容器没有所属窗口");
      }
      const options: MouseEventInit = {
        bubbles: true,
      };
      startEditing(index, new win.MouseEvent("click", options));
    },
    commit: async () => {
      assertAlive();
      if (changingTabs || interactions > 0 || updating || initializing) {
        throw new CodeTabError(CodeTabErrorCode.Busy, "标签组正在变更");
      }
      if (saveCurrentEditor && !(await saveCurrentEditor())) {
        if (
          lastEditError instanceof CodeTabError &&
          lastEditError.code === CodeTabErrorCode.RenderFailed
        ) {
          throw lastEditError;
        }
        throw new CodeTabError(
          disposed ? CodeTabErrorCode.Disposed : CodeTabErrorCode.CommitFailed,
          "当前草稿未保存",
          lastEditError,
        );
      }
    },
    cancel: async () => {
      assertAlive();
      if (session.saving) {
        throw new CodeTabError(CodeTabErrorCode.Busy, "保存已开始，请等待完成");
      }
      await cancelCurrentEditor?.();
    },
    subscribe: (listener) => {
      assertAlive();
      if (typeof listener !== "function") {
        throw new CodeTabError(CodeTabErrorCode.InvalidOptions, "listener 必须是函数");
      }
      listeners.add(listener);
      notify();
      return () => listeners.delete(listener);
    },
    dispose,
  };
  if (!host) {
    registeredController = controller;
    const targets = plugin.referenceTargets.get(group.id) ?? new Set<TabGroupController>();
    targets.add(controller);
    plugin.referenceTargets.set(group.id, targets);
  }
  return controller;
}
