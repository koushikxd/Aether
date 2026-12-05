import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { matchesShortcut } from "../../lib/shortcuts";
import { editorHandle } from "../editor/editorHandle";
import { pageList } from "../pages/pageList";
import { scopeAllows, type AppAction, type KeyTarget } from "./actions";
import { isTextField } from "../../lib/utils";

export interface KeyPlace {
  inSettings: boolean;
  sidebar?: RefObject<HTMLElement | null>;
  pageEmpty?: () => boolean;
}

function keyTarget(target: Element, place: KeyPlace): KeyTarget {
  const editor = editorHandle.current;
  const inEditor = !!editor?.contains(target);
  return {
    inEditor,
    inFindBar: !!editor?.inFindBar(target),
    inInput: isTextField(target),
    editorEmpty: inEditor && !!place.pageEmpty?.(),
    inPageList: !!pageList.current?.contains(target),
    inSidebar: !!place.sidebar?.current?.contains(target),
    inSettings: place.inSettings,
    inDialog: !!target.closest(
      "[role='dialog']:not([data-command-menu]), [role='alertdialog']",
    ),
  };
}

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
