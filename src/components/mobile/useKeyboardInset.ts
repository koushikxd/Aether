import { useSyncExternalStore } from "react";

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
  const gap = window.innerHeight - viewport.height - viewport.offsetTop;
  return gap < 1 ? 0 : gap;
}

export function useKeyboardInset(): number {
  return useSyncExternalStore(subscribe, keyboardHeight);
}
