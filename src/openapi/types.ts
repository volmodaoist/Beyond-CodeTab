import type { CodeTabData, CodeTabOperation } from "../core/tabs/model";
export type { CodeTabData, CodeTabOperation } from "../core/tabs/model";
import type { Component } from "obsidian";
import type { CompletionEngine } from "../core/completion";
import type { CodeTabErrorCode } from "../core/tabs/errors";

export interface CodeTabRenderOptions {
  container: HTMLElement;
  component: Component;
  id: string;
  source: string;
  sourcePath: string;
  readOnly?: boolean;
  onChange?: (expected: string, next: string | null) => Promise<void>;
  onEditingChange?: (editing: boolean) => void;
}

export interface CodeTabUpdate {
  source?: string;
  sourcePath?: string;
  readOnly?: boolean;
}

export interface CodeTabSnapshot {
  readonly source: string;
  readonly revision: number;
  readonly tabs: readonly CodeTabData[];
  readonly activeIndex: number | null;
  readonly readOnly: boolean;
  readonly editing: boolean;
  readonly saving: boolean;
  readonly rendering: boolean;
}

export interface CodeTabApplyOptions {
  expectedRevision: number;
}

export interface CodeTabHandle {
  update(patch: CodeTabUpdate): Promise<void>;
  getSnapshot(): CodeTabSnapshot;
  apply(operations: readonly CodeTabOperation[], options: CodeTabApplyOptions): Promise<void>;
  selectTab(index: number): void;
  focus(target?: "tab" | "content" | "editor"): void;
  startEditing(index?: number): void;
  commit(): Promise<void>;
  cancel(): Promise<void>;
  subscribe(listener: (snapshot: CodeTabSnapshot) => void): () => void;
  dispose(): void;
}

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

export interface CodeTabApi {
  readonly errorCodes: Readonly<typeof CodeTabErrorCode>;
  readonly completion: SharedCompletion;
  readonly capabilities: readonly string[];
  parse(source: string): readonly CodeTabData[];
  serialize(tabs: readonly CodeTabData[]): string;
  render(options: CodeTabRenderOptions): Promise<CodeTabHandle>;
}

export interface CodeTabApiRequest {
  api?: CodeTabApi;
}
