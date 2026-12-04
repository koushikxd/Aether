import { useLayoutEffect, useRef, type RefObject } from "react";

let next: { to: string | null; back: boolean } | null = null;

export function slideTo(to: string | null, back = false) {
  next = { to, back };
}

const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";

export function useScreenSlide(
  ref: RefObject<HTMLElement | null>,
  screen: string,
) {
  const shown = useRef(screen);
  useLayoutEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    const asked = next;
    next = null;
    const element = ref.current;
    if (!asked || (asked.to !== null && asked.to !== screen) || !element) {
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const running of element.getAnimations()) running.cancel();
    element.animate(
      asked.back
        ? [
            { transform: "translateX(-30%)", opacity: 0.6 },
            { transform: "none", opacity: 1 },
          ]
        : [{ transform: "translateX(100%)" }, { transform: "none" }],
      { duration: 250, easing: EASE_OUT },
    );
  }, [ref, screen]);
}
