import { useSyncExternalStore } from "react";

// The keyboard shrinks the visual viewport and leaves the layout viewport
// alone (seen on Android WebView 158), so the gap under the visual viewport
// is the keyboard.
function subscribe(onChange: () => void) {
  const viewport = window.visualViewport;
  viewport?.addEventListener("resize", onChange);
  viewport?.addEventListener("scroll", onChange);
  return () => {
    viewport?.removeEventListener("resize", onChange);
    viewport?.removeEventListener("scroll", onChange);
  };
}

function keyboardHeight(): number {
  const viewport = window.visualViewport;
  if (!viewport) return 0;
  return Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
}

/** How far the soft keyboard covers the bottom of the screen, in px. */
export function useKeyboardInset(): number {
  return useSyncExternalStore(subscribe, keyboardHeight);
}
