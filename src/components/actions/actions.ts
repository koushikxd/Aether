import type { ReactNode } from "react";
import { shortcutDescription, type ShortcutId } from "../../lib/shortcuts";

export const SUB_VIEWS = {
  search: shortcutDescription("searchPages"),
  recent: shortcutDescription("recentPages"),
  theme: "Theme",
  ai: "Edit with AI",
  copy: shortcutDescription("copyExportMenu"),
} as const;

export type SubView = keyof typeof SUB_VIEWS;

export interface KeyTarget {
  inEditor: boolean;
  inFindBar: boolean;
  inInput: boolean;
  editorEmpty: boolean;
  inPageList: boolean;
  inSidebar: boolean;
  inSettings: boolean;
  inDialog: boolean;
}

export interface AppAction {
  label?: string;
  icon?: ReactNode;
  shortcut?: ShortcutId;
  view?: SubView;
  opens?: SubView;
  scope?: "always" | "main" | "page";
  takesKey?: (at: KeyTarget) => boolean;
  enabled?: boolean;
  run: (event?: KeyboardEvent) => void | boolean | Promise<boolean | void>;
}

export function named(shortcut: ShortcutId) {
  return { shortcut, label: shortcutDescription(shortcut) };
}

export function scopeAllows(
  scope: AppAction["scope"] = "page",
  at: KeyTarget,
): boolean {
  if (scope === "always") return true;
  if (at.inSettings) return false;
  return scope === "main" || !at.inDialog;
}
