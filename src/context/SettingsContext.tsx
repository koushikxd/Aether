import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  getSettings,
  patchSettings,
  setPageOrder as setPageOrderService,
  setPagePinned,
} from "../services/settings";
import {
  resolveSettings,
  type AppSettings,
  type SettingsPatch,
} from "../lib/settings";
import type { Settings } from "../types/page";
import { useTauriEvent } from "./useTauriEvent";

interface SettingsContextValue {
  settings: AppSettings;
  current: () => AppSettings;
  update: (patch: SettingsPatch) => Promise<void>;
  setPinned: (id: string, pinned: boolean) => Promise<void>;
  setPageOrder: (ids: string[]) => Promise<void>;
  reload: () => Promise<void>;
  settled: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

function isSettingsKey(key: string, settings: Settings): key is keyof Settings {
  return key in settings;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [stored, setStoredState] = useState<Partial<Settings> | null>(null);
  const storedRef = useRef(stored);
  const setStored = useCallback((next: Partial<Settings>) => {
    storedRef.current = next;
    setStoredState(next);
  }, []);
  const writesRef = useRef(0);
  const writingRef = useRef(0);
  const lastWriteRef = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback(
    (next: Settings) => {
      const prev = storedRef.current;
      if (!prev) {
        setStored(next);
        return;
      }
      const kept: Settings = { ...next };
      let changed = Object.keys(prev).length !== Object.keys(next).length;
      for (const key of Object.keys(next)) {
        if (!isSettingsKey(key, next)) continue;
        if (same(prev[key], next[key]))
          Object.assign(kept, { [key]: prev[key] });
        else changed = true;
      }
      if (changed) setStored(kept);
    },
    [setStored],
  );

  const reload = useCallback(async () => {
    const writes = writesRef.current;
    const next = await getSettings();
    if (writes === writesRef.current && writingRef.current === 0) show(next);
  }, [show]);

  const write = useCallback(
    async (optimistic: SettingsPatch, save: () => Promise<Settings>) => {
      const writes = ++writesRef.current;
      writingRef.current += 1;
      if (Object.keys(optimistic).length > 0) {
        setStored({ ...storedRef.current, ...optimistic });
      }
      const saving = save().finally(() => {
        writingRef.current -= 1;
      });
      lastWriteRef.current = saving.catch(() => {});
      try {
        const saved = await saving;
        if (writes === writesRef.current) show(saved);
      } catch (error) {
        if (writes === writesRef.current) await reload();
        throw error;
      }
    },
    [show, reload, setStored],
  );

  const current = useCallback(
    () => resolveSettings(storedRef.current ?? {}),
    [],
  );

  const settled = useCallback(async () => {
    await lastWriteRef.current;
  }, []);

  const update = useCallback(
    (patch: SettingsPatch) => write(patch, () => patchSettings(patch)),
    [write],
  );

  const setPinned = useCallback(
    (id: string, pinned: boolean) => write({}, () => setPagePinned(id, pinned)),
    [write],
  );

  const setPageOrder = useCallback(
    (ids: string[]) => {
      const pageOrder = { ...storedRef.current?.pageOrder };
      ids.forEach((id, rank) => (pageOrder[id] = rank));
      return write({ pageOrder }, () => setPageOrderService(ids));
    },
    [write],
  );

  useEffect(() => {
    reload()
      .catch((error: unknown) =>
        console.error("Failed to load settings:", error),
      )
      .finally(() => {
        if (!storedRef.current) setStored({});
      });
  }, [reload, setStored]);

  useTauriEvent("settings-changed", () => {
    reload().catch((error: unknown) =>
      console.error("Failed to load settings:", error),
    );
  });

  const settings = useMemo(() => resolveSettings(stored ?? {}), [stored]);
  const value = useMemo(
    () => ({
      settings,
      current,
      update,
      setPinned,
      setPageOrder,
      reload,
      settled,
    }),
    [settings, current, update, setPinned, setPageOrder, reload, settled],
  );

  if (!stored) return null;
  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return context;
}
