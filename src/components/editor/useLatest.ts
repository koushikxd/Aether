import { useLayoutEffect, useRef } from "react";

/** A ref to `value` as of the last commit, for callbacks the editor sets up once. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
