import { useEffect } from "react";

/**
 * A function that one mounted component provides, so code elsewhere can call
 * it without a window event. `current` is null while nothing provides it.
 */
export interface Handle<F> {
  readonly current: F | null;
  /** Makes `fn` current, and returns what takes it back. */
  provide: (fn: F) => () => void;
}

export function createHandle<F>(): Handle<F> {
  let current: F | null = null;
  return {
    get current() {
      return current;
    },
    provide: (fn) => {
      current = fn;
      return () => {
        if (current === fn) current = null;
      };
    },
  };
}

/** Provides `fn` through `handle` while the calling component is mounted. */
export function useProvideHandle<F>(handle: Handle<F>, fn: F) {
  useEffect(() => handle.provide(fn), [handle, fn]);
}
