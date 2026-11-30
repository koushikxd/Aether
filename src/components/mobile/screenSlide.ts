import { useLayoutEffect, useRef, type RefObject } from "react";

// What the user just asked for. Only those changes slide: a title edit
// renames the page and changes the screen too, and must not.
let next: { to: string | null; back: boolean } | null = null;

/**
 * Makes the next change to screen `to` slide: in from the right, or with
 * `back` in from the left. Null `to` takes whichever screen comes next, for
 * a new page whose id is not known yet.
 */
export function slideTo(to: string | null, back = false) {
  next = { to, back };
}

const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";

/**
 * Plays the slide `slideTo` asked for when `screen` changes. Through
 * `animate()` and not a keyed CSS transition: a key would remount the
 * editor on every page and drop its pending save.
 */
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
    // A slide still running gives way to the new one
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
