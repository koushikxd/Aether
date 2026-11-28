import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { usePagesData } from "./PagesContext";

const asSaved = (state: unknown) => state;

function load<T>(key: string | null, parse: (saved: unknown) => T): T {
  if (!key) return parse(null);
  try {
    return parse(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return parse(null);
  }
}

/**
 * State this device keeps per workspace, in localStorage under
 * `aether:<name>:<workspace>`, loaded again when another workspace opens.
 * `parse` turns what was saved (null when nothing was) into the state, and
 * `toSaved` the state into what to save. Pass module-level functions: they
 * must not change between renders.
 */
export function usePersisted<T>(
  name: string,
  parse: (saved: unknown) => T,
  toSaved: (state: T) => unknown = asSaved,
): [T, Dispatch<SetStateAction<T>>] {
  const { workspace } = usePagesData();
  const key = workspace && `aether:${name}:${workspace}`;
  const [state, setState] = useState(() => load(key, parse));

  const [prevKey, setPrevKey] = useState(key);
  if (key !== prevKey) {
    setPrevKey(key);
    setState(load(key, parse));
  }

  useEffect(() => {
    if (key) localStorage.setItem(key, JSON.stringify(toSaved(state)));
  }, [key, state, toSaved]);

  return [state, setState];
}

/** For `parse`: the strings in a saved array. */
export function savedStrings(saved: unknown): string[] {
  return Array.isArray(saved)
    ? saved.filter((id): id is string => typeof id === "string")
    : [];
}
