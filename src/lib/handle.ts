import { useEffect } from "react";

export interface Handle<F> {
  readonly current: F | null;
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

export function useProvideHandle<F>(handle: Handle<F>, fn: F) {
  useEffect(() => handle.provide(fn), [handle, fn]);
}
