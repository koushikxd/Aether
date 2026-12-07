import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePagesActions, usePagesData } from "./PagesContext";
import { usePersisted } from "./usePersisted";
import { onPageEvent } from "../lib/pageEvents";

export interface Tab {
  id: string;
  history: { ids: string[]; index: number };
}

interface TabsState {
  tabs: Tab[];
  activeTabId: string | null;
  closed: { pageId: string; index: number }[];
}

interface TabsContextValue {
  tabs: Tab[];
  activeTabId: string | null;
  openInNewTab: (pageId: string) => void;
  activateTab: (tabId: string) => void;
  activateIndex: (index: number) => void;
  cycleTab: (step: 1 | -1) => void;
  closeTab: (tabId: string) => void;
  closeTabs: (tabIds: string[]) => void;
  closeActiveTab: () => boolean;
  reopenClosedTab: () => void;
  moveTab: (tabId: string, toIndex: number) => void;
  goBack?: () => void;
  goForward?: () => void;
  takeScrollRestore: (pageId: string) => number | undefined;
  reportScroll: (top: number) => void;
}

const TabsContext = createContext<TabsContextValue | null>(null);

export const tabPageId = (tab: Tab) => tab.history.ids[tab.history.index];

const newTab = (pageId: string): Tab => ({
  id: crypto.randomUUID(),
  history: { ids: [pageId], index: 0 },
});

const EMPTY: TabsState = { tabs: [], activeTabId: null, closed: [] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function parseTabs(saved: unknown): TabsState {
  if (!isRecord(saved) || !Array.isArray(saved.tabs)) return EMPTY;
  const tabs = saved.tabs.flatMap((t: unknown): Tab[] =>
    isRecord(t) && typeof t.id === "string" && typeof t.pageId === "string"
      ? [{ id: t.id, history: { ids: [t.pageId], index: 0 } }]
      : [],
  );
  const active = tabs.find((t) => t.id === saved.activeTabId) ?? tabs[0];
  return { tabs, activeTabId: active?.id ?? null, closed: [] };
}

function savedTabs(state: TabsState) {
  return {
    tabs: state.tabs.map((t) => ({ id: t.id, pageId: tabPageId(t) })),
    activeTabId: state.activeTabId,
  };
}

function removeTabs(
  state: TabsState,
  remove: (tab: Tab) => boolean,
): TabsState {
  const tabs = state.tabs.filter((t) => !remove(t));
  if (tabs.length === state.tabs.length) return state;
  if (tabs.some((t) => t.id === state.activeTabId)) {
    return { ...state, tabs };
  }
  const at = state.tabs.findIndex((t) => t.id === state.activeTabId);
  let next = state.tabs.slice(at + 1).find((t) => tabs.includes(t));
  for (let i = at - 1; !next && i >= 0; i--) {
    if (tabs.includes(state.tabs[i])) next = state.tabs[i];
  }
  return { ...state, tabs, activeTabId: next?.id ?? null };
}

function placePage(
  state: TabsState,
  pageId: string,
  inNewTab: boolean,
): TabsState {
  const existing = state.tabs.find((t) => tabPageId(t) === pageId);
  if (existing) return { ...state, activeTabId: existing.id };
  const at = state.tabs.findIndex((t) => t.id === state.activeTabId);
  if (inNewTab || at < 0) {
    const tab = newTab(pageId);
    const tabs = [...state.tabs];
    tabs.splice(at + 1, 0, tab);
    return { ...state, tabs, activeTabId: tab.id };
  }
  const tabs = state.tabs.map((t, i) => {
    if (i !== at) return t;
    const ids = [...t.history.ids.slice(0, t.history.index + 1), pageId];
    return { ...t, history: { ids, index: ids.length - 1 } };
  });
  return { ...state, tabs };
}

function nearest(
  ids: string[],
  start: number,
  step: 1 | -1,
  ok: (id: string) => boolean,
): number {
  for (let i = start; i >= 0 && i < ids.length; i += step) {
    if (ok(ids[i])) return i;
  }
  return -1;
}

export function TabsProvider({ children }: { children: ReactNode }) {
  const { pages, selectedPageId } = usePagesData();
  const { selectPage, closePage } = usePagesActions();
  const [state, setState] = usePersisted("tabs", parseTabs, savedTabs);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const scrollsRef = useRef(new Map<string, number>());
  const restoreRef = useRef<{ pageId: string; top: number } | null>(null);
  const shownPageRef = useRef<string | null>(null);
  const lastScrollRef = useRef(0);

  const [prevSelectedId, setPrevSelectedId] = useState(selectedPageId);
  if (selectedPageId !== prevSelectedId) {
    setPrevSelectedId(selectedPageId);
    if (selectedPageId) {
      const inNewTab = selectedPageId === createdId;
      setState((s) => placePage(s, selectedPageId, inNewTab));
    }
    if (createdId) setCreatedId(null);
  }

  const pagesById = useMemo(
    () => new Map(pages.map((page) => [page.id, page])),
    [pages],
  );
  const [prevPages, setPrevPages] = useState(pages);
  if (pages !== prevPages) {
    setPrevPages(pages);
    setState((s) =>
      removeTabs(s, (t) => {
        const id = tabPageId(t);
        return id !== selectedPageId && !pagesById.has(id);
      }),
    );
  }

  const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
  const activePageId = activeTab ? tabPageId(activeTab) : null;
  useEffect(() => {
    if (
      activePageId &&
      activePageId !== selectedPageId &&
      pagesById.has(activePageId)
    ) {
      void selectPage(activePageId);
    }
  }, [activePageId, selectedPageId, pagesById, selectPage]);

  useEffect(
    () =>
      onPageEvent((event) => {
        if (event.type === "created") {
          setCreatedId(event.id);
        } else if (event.type === "moved") {
          const { newIdOf } = event;
          setState((s) => ({
            ...s,
            tabs: s.tabs.map((t) => ({
              ...t,
              history: { ...t.history, ids: t.history.ids.map(newIdOf) },
            })),
            closed: s.closed.map((c) => ({ ...c, pageId: newIdOf(c.pageId) })),
          }));
        } else {
          const { isDeleted } = event;
          setState((s) => removeTabs(s, (t) => isDeleted(tabPageId(t))));
        }
      }),
    [setState],
  );

  const leftTabRef = useRef(state.activeTabId);
  useLayoutEffect(() => {
    const leaving = leftTabRef.current;
    leftTabRef.current = state.activeTabId;
    if (!leaving || leaving === state.activeTabId) return;
    const left = state.tabs.find((t) => t.id === leaving);
    if (left && tabPageId(left) === shownPageRef.current) {
      scrollsRef.current.set(leaving, lastScrollRef.current);
    }
    const top = state.activeTabId && scrollsRef.current.get(state.activeTabId);
    restoreRef.current =
      activePageId && typeof top === "number"
        ? { pageId: activePageId, top }
        : null;
  }, [state.activeTabId, state.tabs, activePageId]);

  const openInNewTab = useCallback(
    (pageId: string) => setState((s) => placePage(s, pageId, true)),
    [setState],
  );

  const activateTab = useCallback(
    (tabId: string) =>
      setState((s) =>
        s.tabs.some((t) => t.id === tabId) ? { ...s, activeTabId: tabId } : s,
      ),
    [setState],
  );

  const activateIndex = useCallback(
    (index: number) => {
      const tab = state.tabs[index < 0 ? state.tabs.length + index : index];
      if (tab) activateTab(tab.id);
    },
    [state.tabs, activateTab],
  );

  const cycleTab = useCallback(
    (step: 1 | -1) => {
      const count = state.tabs.length;
      if (count < 2) return;
      const at = state.tabs.findIndex((t) => t.id === state.activeTabId);
      activateTab(state.tabs[(at + step + count) % count].id);
    },
    [state, activateTab],
  );

  const closeTabs = useCallback(
    (tabIds: string[]) => {
      const closing = new Set(tabIds);
      for (const id of closing) scrollsRef.current.delete(id);
      if (state.tabs.every((t) => closing.has(t.id))) closePage();
      setState((s) => {
        const closed = s.tabs.reduceRight<TabsState["closed"]>(
          (acc, t, index) =>
            closing.has(t.id) ? [...acc, { pageId: tabPageId(t), index }] : acc,
          [],
        );
        if (closed.length === 0) return s;
        return {
          ...removeTabs(s, (t) => closing.has(t.id)),
          closed: [...s.closed, ...closed],
        };
      });
    },
    [state.tabs, setState, closePage],
  );

  const closeTab = useCallback(
    (tabId: string) => closeTabs([tabId]),
    [closeTabs],
  );

  const closeActiveTab = useCallback(() => {
    if (!state.activeTabId) return false;
    closeTab(state.activeTabId);
    return true;
  }, [state.activeTabId, closeTab]);

  const reopenClosedTab = useCallback(() => {
    setState((s) => {
      const open = new Set(s.tabs.map(tabPageId));
      const closed = [...s.closed];
      for (let entry = closed.pop(); entry; entry = closed.pop()) {
        if (pagesById.has(entry.pageId) && !open.has(entry.pageId)) {
          const tab = newTab(entry.pageId);
          const tabs = [...s.tabs];
          tabs.splice(Math.min(entry.index, tabs.length), 0, tab);
          return { tabs, activeTabId: tab.id, closed };
        }
      }
      return s.closed.length ? { ...s, closed } : s;
    });
  }, [pagesById, setState]);

  const moveTab = useCallback(
    (tabId: string, toIndex: number) => {
      setState((s) => {
        const from = s.tabs.findIndex((t) => t.id === tabId);
        if (from < 0 || from === toIndex) return s;
        const tabs = [...s.tabs];
        tabs.splice(toIndex, 0, ...tabs.splice(from, 1));
        return { ...s, tabs };
      });
    },
    [setState],
  );

  const openElsewhere = new Set(
    state.tabs.filter((t) => t !== activeTab).map(tabPageId),
  );
  const canVisit = (id: string) => pagesById.has(id) && !openElsewhere.has(id);
  const history = activeTab?.history;
  const backIndex = history
    ? nearest(history.ids, history.index - 1, -1, canVisit)
    : -1;
  const forwardIndex = history
    ? nearest(history.ids, history.index + 1, 1, canVisit)
    : -1;

  const goTo = useCallback(
    (index: number) =>
      setState((s) => ({
        ...s,
        tabs: s.tabs.map((t) =>
          t.id === s.activeTabId
            ? { ...t, history: { ...t.history, index } }
            : t,
        ),
      })),
    [setState],
  );

  const takeScrollRestore = useCallback((pageId: string) => {
    shownPageRef.current = pageId;
    const restore = restoreRef.current;
    const top = restore?.pageId === pageId ? restore.top : undefined;
    if (top !== undefined) restoreRef.current = null;
    lastScrollRef.current = top ?? 0;
    return top;
  }, []);

  const reportScroll = useCallback((top: number) => {
    lastScrollRef.current = top;
  }, []);

  const value = useMemo<TabsContextValue>(
    () => ({
      tabs: state.tabs,
      activeTabId: state.activeTabId,
      openInNewTab,
      activateTab,
      activateIndex,
      cycleTab,
      closeTab,
      closeTabs,
      closeActiveTab,
      reopenClosedTab,
      moveTab,
      goBack: backIndex >= 0 ? () => goTo(backIndex) : undefined,
      goForward: forwardIndex >= 0 ? () => goTo(forwardIndex) : undefined,
      takeScrollRestore,
      reportScroll,
    }),
    [
      state,
      openInNewTab,
      activateTab,
      activateIndex,
      cycleTab,
      closeTab,
      closeTabs,
      closeActiveTab,
      reopenClosedTab,
      moveTab,
      backIndex,
      forwardIndex,
      goTo,
      takeScrollRestore,
      reportScroll,
    ],
  );

  return <TabsContext.Provider value={value}>{children}</TabsContext.Provider>;
}

export function useTabs() {
  const context = useContext(TabsContext);
  if (!context) throw new Error("useTabs must be used within a TabsProvider");
  return context;
}

export function useOptionalTabs() {
  return useContext(TabsContext);
}
