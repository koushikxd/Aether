import { useSyncExternalStore } from "react";
import { isAndroid } from "../../lib/platform";

const NARROW = "(max-width: 640px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isNarrow = () => window.matchMedia(NARROW).matches;

export function useMobileShell(): boolean {
  const narrow = useSyncExternalStore(subscribe, isNarrow);
  return isAndroid || narrow;
}
