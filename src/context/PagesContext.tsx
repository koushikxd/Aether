import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import type { Page, PageMetadata } from "../types/page";
import * as pagesService from "../services/pages";
import { errorMessage } from "../lib/errors";
import { emitPageEvent, onPageEvent } from "../lib/pageEvents";
import { isInside } from "../lib/pageIds";
import { useSettings } from "./SettingsContext";
import { useTauriEvent } from "./useTauriEvent";

const movedFrom = (from: string, to: string) => (id: string) =>
  isInside(id, from) ? to + id.slice(from.length) : id;

const OWN_WRITE_MS = 1500;

function showFailure(error: unknown, fallback: string) {
  console.error(fallback, error);
  toast.error(errorMessage(error, fallback));
}

function keepUnchanged(
  prev: PageMetadata[],
  next: PageMetadata[],
): PageMetadata[] {
  const byId = new Map(prev.map((page) => [page.id, page]));
  return next.map((page) => {
    const old = byId.get(page.id);
    return old?.title === page.title &&
      old.preview === page.preview &&
      old.modified === page.modified
      ? old
      : page;
  });
}

interface PagesDataContextValue {
  pages: PageMetadata[];
  pinnedIds: Set<string>;
  selectedPageId: string | null;
  currentPage: Page | null;
  workspace: string | null;
  isLoading: boolean;
  hasExternalChanges: boolean;
  reloadVersion: number;
}

type EditsSettler = (onHeld: () => void) => Promise<void>;

interface PagesActionsContextValue {
  selectPage: (id: string) => Promise<void>;
  closePage: () => void;
  createPage: () => Promise<boolean>;
  createSubPage: (
    parentId: string,
    onCreated?: (id: string) => void,
  ) => Promise<boolean>;
  consumePendingNewPage: (id: string) => boolean;
  savePage: (
    content: string,
    pageId?: string,
    onSaved?: (page: Page) => void,
  ) => Promise<void>;
  setPendingSaveFlush: (flush: (() => Promise<void>) | null) => void;
  setEditsSettler: (settle: EditsSettler | null) => void;
  settleEdits: EditsSettler;
  deletePage: (id: string) => Promise<boolean>;
  duplicatePage: (id: string) => Promise<boolean>;
  refreshPages: () => Promise<void>;
  reloadCurrentPage: () => Promise<void>;
  setWorkspace: (path: string) => Promise<boolean>;
  removeWorkspace: () => Promise<boolean>;
  pinPage: (id: string) => Promise<boolean>;
  unpinPage: (id: string) => Promise<boolean>;
  movePage: (id: string, parentId: string) => Promise<boolean>;
  orderPages: (ids: string[]) => Promise<boolean>;
}

const PagesDataContext = createContext<PagesDataContextValue | null>(null);
const PagesActionsContext = createContext<PagesActionsContextValue | null>(
  null,
);

export function PagesProvider({ children }: { children: ReactNode }) {
  const {
    settings,
    reload: reloadSettings,
    setPinned,
    setPageOrder,
    settled: settingsSettled,
  } = useSettings();
  const [listed, setListed] = useState<PageMetadata[]>([]);
  const pinnedIds = useMemo(
    () => new Set(settings.pinnedPageIds),
    [settings.pinnedPageIds],
  );
  const pages = useMemo(() => {
    const sorted = [...listed];
    sorted.sort(
      (a, b) =>
        Number(pinnedIds.has(b.id)) - Number(pinnedIds.has(a.id)) ||
        b.modified - a.modified,
    );
    return sorted;
  }, [listed, pinnedIds]);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<Page | null>(null);
  const [workspace, setWorkspaceState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasExternalChanges, setHasExternalChanges] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);

  const ownWritesRef = useRef(new Map<string, number>());
  const movesInFlightRef = useRef(0);
  const refreshDeferredRef = useRef(false);
  const refreshTimeoutRef = useRef<number | null>(null);
  const selectedPageIdRef = useRef<string | null>(null);
  const currentPageRef = useRef<Page | null>(null);
  useLayoutEffect(() => {
    selectedPageIdRef.current = selectedPageId;
    currentPageRef.current = currentPage;
  }, [selectedPageId, currentPage]);
  const selectRequestIdRef = useRef(0);
  const pendingNewPageIdRef = useRef<string | null>(null);
  const flushPendingSaveRef = useRef<(() => Promise<void>) | null>(null);
  const settleEditsRef = useRef<EditsSettler | null>(null);

  const markOwnWrite = useCallback((id: string) => {
    ownWritesRef.current.set(id, Date.now() + OWN_WRITE_MS);
  }, []);
  const isOwnWrite = (id: string) =>
    (ownWritesRef.current.get(id) ?? 0) > Date.now();

  const refreshPages = useCallback(async () => {
    if (!workspace) return;
    if (movesInFlightRef.current > 0) {
      refreshDeferredRef.current = true;
      return;
    }
    try {
      const [pagesList] = await Promise.all([
        pagesService.listPages(),
        reloadSettings(),
      ]);
      setListed((prev) => keepUnchanged(prev, pagesList));
    } catch (err) {
      showFailure(
        err,
        "Could not load the pages. Check that the workspace folder still exists.",
      );
    }
  }, [workspace, reloadSettings]);

  const whileMoving = useCallback(
    <T,>(move: () => Promise<T>): Promise<T> => {
      movesInFlightRef.current++;
      return move().finally(() => {
        movesInFlightRef.current--;
        if (movesInFlightRef.current === 0 && refreshDeferredRef.current) {
          refreshDeferredRef.current = false;
          void refreshPages();
        }
      });
    },
    [refreshPages],
  );

  const scheduleRefresh = useCallback(() => {
    if (refreshTimeoutRef.current) {
      clearTimeout(refreshTimeoutRef.current);
    }
    refreshTimeoutRef.current = window.setTimeout(() => {
      refreshTimeoutRef.current = null;
      void refreshPages();
    }, 300);
  }, [refreshPages]);

  const mutate = useCallback(
    async (
      failure: string,
      change: (current: (id: string) => string) => Promise<void>,
    ): Promise<boolean> => {
      let current = (id: string) => id;
      const stop = onPageEvent((event) => {
        if (event.type !== "moved") return;
        const before = current;
        current = (id) => event.newIdOf(before(id));
      });
      try {
        try {
          await flushPendingSaveRef.current?.();
        } finally {
          stop();
        }
        await change(current);
        return true;
      } catch (err) {
        showFailure(err, failure);
        return false;
      }
    },
    [],
  );

  const selectPage = useCallback(async (id: string) => {
    const requestId = ++selectRequestIdRef.current;
    try {
      if (pendingNewPageIdRef.current !== id) {
        pendingNewPageIdRef.current = null;
      }
      setSelectedPageId(id);
      setHasExternalChanges(false);
      const page = await pagesService.readPage(id);
      if (requestId !== selectRequestIdRef.current) return;
      setCurrentPage(page);
    } catch (err) {
      if (requestId !== selectRequestIdRef.current) return;
      showFailure(
        err,
        "Could not open the page. Check that its file still exists.",
      );
    }
  }, []);

  const closePage = useCallback(() => {
    selectRequestIdRef.current += 1;
    pendingNewPageIdRef.current = null;
    setSelectedPageId(null);
    setCurrentPage(null);
    setHasExternalChanges(false);
  }, []);

  const reloadCurrentPage = useCallback(async () => {
    if (!selectedPageIdRef.current) return;
    const requestId = selectRequestIdRef.current;
    try {
      const page = await pagesService.readPage(selectedPageIdRef.current);
      if (requestId !== selectRequestIdRef.current) return;
      setCurrentPage(page);
      setHasExternalChanges(false);
      setReloadVersion((v) => v + 1);
    } catch (err) {
      if (requestId !== selectRequestIdRef.current) return;
      showFailure(
        err,
        "Could not reload the page. Check that its file still exists.",
      );
    }
  }, []);

  const openCreated = useCallback(
    async (
      page: Page,
      focusTitle: boolean,
      onCreated?: (id: string) => void,
    ) => {
      selectRequestIdRef.current += 1;
      if (focusTitle) pendingNewPageIdRef.current = page.id;
      markOwnWrite(page.id);
      await refreshPages();
      emitPageEvent({ type: "created", id: page.id });
      onCreated?.(page.id);
      setCurrentPage(page);
      setSelectedPageId(page.id);
    },
    [markOwnWrite, refreshPages],
  );

  const createSubPage = useCallback(
    (parentId: string, onCreated?: (id: string) => void) =>
      mutate("Could not create the page. Try again.", async (current) => {
        const page = await pagesService.createPage(current(parentId));
        await openCreated(page, true, onCreated);
      }),
    [mutate, openCreated],
  );

  const createPage = useCallback(
    () =>
      mutate("Could not create the page. Try again.", async () => {
        await openCreated(await pagesService.createPage(), true);
      }),
    [mutate, openCreated],
  );

  const duplicatePage = useCallback(
    (id: string) =>
      mutate("Could not duplicate the page. Try again.", async (current) => {
        const copy = await pagesService.duplicatePage(current(id));
        await openCreated(await pagesService.readPage(copy.id), false);
      }),
    [mutate, openCreated],
  );

  const consumePendingNewPage = useCallback((id: string) => {
    if (pendingNewPageIdRef.current !== id) {
      pendingNewPageIdRef.current = null;
      return false;
    }
    pendingNewPageIdRef.current = null;
    return true;
  }, []);

  const followSelectedPage = useCallback(
    async (newIdOf: (id: string) => string) => {
      const oldId = selectedPageIdRef.current;
      if (!oldId) return;
      const id = newIdOf(oldId);
      const loaded = currentPageRef.current?.content;
      const page = await pagesService.readPage(id);
      if (selectedPageIdRef.current !== oldId) return;
      markOwnWrite(id);
      if (id !== oldId) {
        selectRequestIdRef.current += 1;
        setSelectedPageId(id);
        setCurrentPage(page);
      } else if (page.content !== loaded) {
        setCurrentPage(page);
        setReloadVersion((v) => v + 1);
      }
    },
    [markOwnWrite],
  );

  const savePage = useCallback(
    async (
      content: string,
      pageId?: string,
      onSaved?: (page: Page) => void,
    ) => {
      const savingPageId = pageId || currentPageRef.current?.id;
      if (!savingPageId) return;
      let updatedId: string | null = null;

      try {
        markOwnWrite(savingPageId);
        const updated = await pagesService.savePage(savingPageId, content);
        updatedId = updated.id;
        markOwnWrite(savingPageId);
        markOwnWrite(updated.id);
        onSaved?.(updated);

        if (updated.id !== savingPageId) {
          emitPageEvent({
            type: "moved",
            newIdOf: movedFrom(savingPageId, updated.id),
          });
        }

        setHasExternalChanges(false);

        setSelectedPageId((prevId) => {
          if (prevId === savingPageId) {
            setCurrentPage(updated);
            return updated.id;
          }
          return prevId;
        });

        const prefix = `${savingPageId}/`;
        if (
          updated.id !== savingPageId &&
          selectedPageIdRef.current?.startsWith(prefix)
        ) {
          await followSelectedPage(movedFrom(savingPageId, updated.id));
        }

        scheduleRefresh();
      } catch (err) {
        showFailure(
          err,
          "Could not save the page. Check that the workspace folder still exists.",
        );
        ownWritesRef.current.delete(savingPageId);
        if (updatedId) ownWritesRef.current.delete(updatedId);
      }
    },
    [markOwnWrite, scheduleRefresh, followSelectedPage],
  );

  const deletePage = useCallback(
    (id: string) =>
      mutate("Could not delete the page. Try again.", async (current) => {
        const deleted = current(id);
        const isDeleted = (pageId: string) => isInside(pageId, deleted);
        await pagesService.deletePage(deleted);
        emitPageEvent({ type: "deleted", isDeleted });
        setSelectedPageId((prevId) => {
          if (prevId && isDeleted(prevId)) {
            setCurrentPage(null);
            return null;
          }
          return prevId;
        });
        await refreshPages();
      }),
    [mutate, refreshPages],
  );

  const pinPage = useCallback(
    (id: string) =>
      mutate("Could not pin the page. Try again.", async (current) => {
        await setPinned(current(id), true);
      }),
    [mutate, setPinned],
  );

  const unpinPage = useCallback(
    (id: string) =>
      mutate("Could not unpin the page. Try again.", async (current) => {
        await setPinned(current(id), false);
      }),
    [mutate, setPinned],
  );

  const orderPages = useCallback(
    (ids: string[]) =>
      mutate("Could not reorder the pages. Try again.", async (current) => {
        await setPageOrder(ids.map(current));
      }),
    [mutate, setPageOrder],
  );

  const setPendingSaveFlush = useCallback(
    (flush: (() => Promise<void>) | null) => {
      flushPendingSaveRef.current = flush;
    },
    [],
  );

  const setEditsSettler = useCallback((settle: EditsSettler | null) => {
    settleEditsRef.current = settle;
  }, []);

  const settleEdits = useCallback<EditsSettler>(async (onHeld) => {
    await settleEditsRef.current?.(onHeld);
  }, []);

  const movePageAction = useCallback(
    (id: string, parentId: string) =>
      mutate("Could not move the page. Try again.", async (current) => {
        const from = current(id);
        const newId = await whileMoving(() =>
          pagesService.movePage(from, current(parentId)),
        );
        const newIdOf = movedFrom(from, newId);
        emitPageEvent({ type: "moved", newIdOf });
        await followSelectedPage(newIdOf);
        await refreshPages();
      }),
    [mutate, refreshPages, followSelectedPage, whileMoving],
  );

  const loadWorkspace = useCallback(
    async (path: string) => {
      setWorkspaceState(path);
      setSelectedPageId(null);
      setCurrentPage(null);
      const [pagesList] = await Promise.all([
        pagesService.listPages(),
        reloadSettings(),
      ]);
      setListed(pagesList);
    },
    [reloadSettings],
  );

  const setWorkspace = useCallback(
    (path: string) =>
      mutate(
        "Could not open the workspace. Check that the folder still exists.",
        async () => {
          await pagesService.setWorkspace(path);
          await loadWorkspace(path);
        },
      ),
    [mutate, loadWorkspace],
  );

  const removeWorkspace = useCallback(
    () =>
      mutate("Could not remove the workspace. Try again.", async () => {
        await pagesService.removeWorkspace();
        closePage();
        setListed([]);
        setWorkspaceState(null);
      }),
    [mutate, closePage],
  );

  useEffect(() => {
    async function init() {
      try {
        const folder = await pagesService.getWorkspace();
        if (folder) await loadWorkspace(folder);
      } catch (err) {
        showFailure(
          err,
          "Could not open the workspace. Check that the folder still exists.",
        );
      } finally {
        setIsLoading(false);
      }
    }
    void init();
  }, [loadWorkspace]);

  useTauriEvent("set-workspace", (path) => {
    loadWorkspace(path).catch((err: unknown) =>
      showFailure(
        err,
        "Could not open the workspace. Check that the folder still exists.",
      ),
    );
  });

  useTauriEvent("file-change", ({ changedIds }) => {
    const externalChanges = changedIds.filter((id) => !isOwnWrite(id));
    if (externalChanges.length === 0) return;
    void refreshPages();
    const currentId = selectedPageIdRef.current;
    if (currentId && externalChanges.includes(currentId)) {
      setHasExternalChanges(true);
    }
  });

  useTauriEvent("select-page", (id) => {
    void refreshPages();
    void selectPage(id);
  });

  const ignoredPatterns = settings.ignoredPatterns;
  const listedIgnoredRef = useRef(ignoredPatterns);
  useEffect(() => {
    if (listedIgnoredRef.current === ignoredPatterns) return;
    listedIgnoredRef.current = ignoredPatterns;
    void settingsSettled().then(refreshPages);
  }, [ignoredPatterns, settingsSettled, refreshPages]);

  const dataValue = useMemo<PagesDataContextValue>(
    () => ({
      pages,
      pinnedIds,
      selectedPageId,
      currentPage,
      workspace,
      isLoading,
      hasExternalChanges,
      reloadVersion,
    }),
    [
      pages,
      pinnedIds,
      selectedPageId,
      currentPage,
      workspace,
      isLoading,
      hasExternalChanges,
      reloadVersion,
    ],
  );

  const actionsValue = useMemo<PagesActionsContextValue>(
    () => ({
      selectPage,
      closePage,
      createPage,
      createSubPage,
      consumePendingNewPage,
      savePage,
      setPendingSaveFlush,
      setEditsSettler,
      settleEdits,
      deletePage,
      duplicatePage,
      refreshPages,
      reloadCurrentPage,
      setWorkspace,
      removeWorkspace,
      pinPage,
      unpinPage,
      movePage: movePageAction,
      orderPages,
    }),
    [
      selectPage,
      closePage,
      createPage,
      createSubPage,
      consumePendingNewPage,
      savePage,
      setPendingSaveFlush,
      setEditsSettler,
      settleEdits,
      deletePage,
      duplicatePage,
      refreshPages,
      reloadCurrentPage,
      setWorkspace,
      removeWorkspace,
      pinPage,
      unpinPage,
      movePageAction,
      orderPages,
    ],
  );

  return (
    <PagesActionsContext.Provider value={actionsValue}>
      <PagesDataContext.Provider value={dataValue}>
        {children}
      </PagesDataContext.Provider>
    </PagesActionsContext.Provider>
  );
}

export function usePagesData() {
  const context = useContext(PagesDataContext);
  if (!context) {
    throw new Error("usePagesData must be used within a PagesProvider");
  }
  return context;
}

export function usePagesActions() {
  const context = useContext(PagesActionsContext);
  if (!context) {
    throw new Error("usePagesActions must be used within a PagesProvider");
  }
  return context;
}

export function usePages() {
  const data = usePagesData();
  const actions = usePagesActions();
  return { ...data, ...actions };
}

export function useOptionalPages() {
  const data = useContext(PagesDataContext);
  const actions = useContext(PagesActionsContext);
  if (!data || !actions) return null;
  return { ...data, ...actions };
}
