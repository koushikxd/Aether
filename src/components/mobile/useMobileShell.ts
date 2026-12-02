import { useSyncExternalStore } from "react";
import { isAndroid } from "../../lib/platform";

// Phones are 360 to 430 px wide in portrait. The desktop layout needs the
// sidebar (180 px at least) beside an editor of 480 px or more, so below
// 640 px it cannot fit both.
const NARROW = "(max-width: 640px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isNarrow = () => window.matchMedia(NARROW).matches;

/**
 * Whether to show the phone layout. Android always gets it: a phone turned
 * sideways is wider than the breakpoint, and the desktop-only features
 * (AI, CLI, updater) do not exist there.
 */
export function useMobileShell(): boolean {
  const narrow = useSyncExternalStore(subscribe, isNarrow);
  return isAndroid || narrow;
}
