import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { matchesShortcut } from "../../lib/shortcuts";
import { editorHandle } from "../editor/editorHandle";
import { pageList } from "../pages/pageList";
import { scopeAllows, type AppAction, type KeyTarget } from "./actions";

/** What the window knows about where its keys land. */
export interface KeyPlace {
  inSettings: boolean;
  sidebar?: RefObject<HTMLElement | null>;
  /** Whether the open page has no content. */
  pageEmpty?: () => boolean;
}

function keyTarget(target: Element, place: KeyPlace): KeyTarget {
  const editor = editorHandle.current;
  const inEditor = !!editor?.contains(target);
  return {
    inEditor,
    inFindBar: !!editor?.inFindBar(target),
    inInput: target.tagName === "INPUT" || target.tagName === "TEXTAREA",
    editorEmpty: inEditor && !!place.pageEmpty?.(),
    inPageList: !!pageList.current?.contains(target),
    inSidebar: !!place.sidebar?.current?.contains(target),
    inSettings: place.inSettings,
    // Dialogs handle their own Tab, Enter, and arrow keys. The command menu
    // is one only to stack over Settings, and its keys switch its views.
    inDialog: !!target.closest(
      "[role='dialog']:not([data-command-menu]), [role='alertdialog']",
    ),
  };
}

/**
 * Runs the first of `actions` whose shortcut matches a key pressed in the
 * window, and keeps the key from doing anything else. The listener reads
 * the actions and place of the last render.
 */
export function useShortcutKeys(
  actions: Record<string, AppAction>,
  place: KeyPlace,
) {
  const latest = useRef({ actions, place });
  useLayoutEffect(() => {
    latest.current = { actions, place };
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.target instanceof Element)) return;
      const at = keyTarget(e.target, latest.current.place);
      for (const action of Object.values(latest.current.actions)) {
        if (!action.shortcut || !scopeAllows(action.scope, at)) continue;
        if (!matchesShortcut(e, action.shortcut)) continue;
        if (action.takesKey && !action.takesKey(at)) continue;
        e.preventDefault();
        if (action.enabled !== false) void action.run(e);
        return;
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
