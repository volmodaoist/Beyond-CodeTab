import { completionStatus } from "@codemirror/autocomplete";
import { indentUnit } from "@codemirror/language";
import { EditorSelection, Prec } from "@codemirror/state";
import type { ChangeSpec, Extension, StateField, TransactionSpec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import type { DecorationSet, KeyBinding } from "@codemirror/view";

/** 复用 Prism 已识别的注释范围，不把字符串里的 # 或 // 当成注释。 */
export function commentIndentKeymap(tokens: StateField<DecorationSet>): Extension {
  const binding: KeyBinding = {
    key: "Tab",
    run(view) {
      const { state } = view;
      const { main, ranges } = state.selection;
      const line = state.doc.lineAt(main.from);
      if (
        state.readOnly ||
        ranges.length !== 1 ||
        main.to > line.to ||
        completionStatus(state) === "active"
      ) {
        return false;
      }
      for (
        let mark = state.field(tokens).iter(line.from);
        mark.value && mark.from <= line.to;
        mark.next()
      ) {
        const spec: unknown = mark.value.spec;
        if (
          !spec ||
          typeof spec !== "object" ||
          !("class" in spec) ||
          typeof spec.class !== "string" ||
          !spec.class.split(" ").includes("comment") ||
          mark.from < line.from ||
          mark.to > line.to ||
          main.to > mark.to
        ) {
          continue;
        }
        // 只移动代码后面的行尾注释。光标可在注释中，也可在代码和注释之间的空白处。
        if (
          !state.doc.sliceString(line.from, mark.from).trim() ||
          state.doc.sliceString(mark.to, line.to).trim() ||
          (main.from < mark.from && state.doc.sliceString(main.from, mark.from).trim())
        ) {
          continue;
        }
        const insert = state.facet(indentUnit);
        const shift = (pos: number) => (pos >= mark.from ? pos + insert.length : pos);
        const change: ChangeSpec = {
          from: mark.from,
          insert,
        };
        const transaction: TransactionSpec = {
          changes: change,
          selection: EditorSelection.single(shift(main.anchor), shift(main.head)),
          userEvent: "input.indent",
          scrollIntoView: true,
        };
        view.dispatch(transaction);
        return true;
      }
      return false;
    },
  };
  return Prec.highest(keymap.of([binding]));
}
