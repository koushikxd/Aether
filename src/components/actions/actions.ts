import type { ReactNode } from "react";
import { shortcutDescription, type ShortcutId } from "../../lib/shortcuts";

/** The command menu's sub-views, by the name each shows. */
export const SUB_VIEWS = {
  search: shortcutDescription("searchPages"),
  recent: shortcutDescription("recentPages"),
  theme: "Theme",
  ai: "Edit with AI",
  copy: shortcutDescription("copyExportMenu"),
} as const;

export type SubView = keyof typeof SUB_VIEWS;

/** Where a key was pressed, for actions that take their key only in some places. */
export interface KeyTarget {
  /** In the page's text. */
  inEditor: boolean;
  inFindBar: boolean;
  inInput: boolean;
  /** In the editor of a page with no content. */
  editorEmpty: boolean;
  inPageList: boolean;
  inSidebar: boolean;
  inSettings: boolean;
  inDialog: boolean;
}

/**
 * One command: what its command menu row, its shortcut, and any menu that
 * shows it run. A label is all it takes to get a command menu row.
 */
export interface AppAction {
  /** The command menu row; unset keeps the action out of the menu. */
  label?: string;
  icon?: ReactNode;
  shortcut?: ShortcutId;
  /** The command menu view the row is in; the root when unset. */
  view?: SubView;
  /** The row opens this sub-view instead of running. */
  opens?: SubView;
  /**
   * Where the shortcut works: "always", "main" (in dialogs but not in
   * Settings), or "page", the default (in neither).
   */
  scope?: "always" | "main" | "page";
  /** Whether the key is this action's here; it goes on to others otherwise. */
  takesKey?: (at: KeyTarget) => boolean;
  /** Whether it can run now. The command menu hides it otherwise. */
  enabled?: boolean;
  /** False, or a promise of false, keeps the command menu open: nothing happened. */
  run: (event?: KeyboardEvent) => void | boolean | Promise<boolean | void>;
}

/** An action whose label is its shortcut's description, so the two never differ. */
export function named(shortcut: ShortcutId) {
  return { shortcut, label: shortcutDescription(shortcut) };
}

/** Whether an action of `scope` takes keys pressed at `at`. */
export function scopeAllows(
  scope: AppAction["scope"] = "page",
  at: KeyTarget,
): boolean {
  if (scope === "always") return true;
  if (at.inSettings) return false;
  return scope === "main" || !at.inDialog;
}
