import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { onPageEvent } from "../lib/pageEvents";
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

export function savedStrings(saved: unknown): string[] {
  return Array.isArray(saved)
    ? saved.filter((id): id is string => typeof id === "string")
    : [];
}

export function usePersistedPageIds(
  name: string,
): [string[], Dispatch<SetStateAction<string[]>>] {
  const [ids, setIds] = usePersisted(name, savedStrings);
  useEffect(
    () =>
      onPageEvent((event) => {
        if (event.type === "moved") {
          setIds((prev) => [...new Set(prev.map(event.newIdOf))]);
        } else if (event.type === "deleted") {
          setIds((prev) => prev.filter((id) => !event.isDeleted(id)));
        }
      }),
    [setIds],
  );
  return [ids, setIds];
}
