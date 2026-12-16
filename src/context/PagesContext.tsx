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
import type { ArchivedPage } from "../services/pages";
import { errorMessage } from "../lib/errors";
import { emitPageEvent, followMoves } from "../lib/pageEvents";
import { isInside } from "../lib/pageIds";
import { useSettings } from "./SettingsContext";
import { useTauriEvent } from "./useTauriEvent";
import { editorSave, type UndoPoint } from "./editorSave";

const movedFrom = (from: string, to: string) => (id: string) =>
  isInside(id, from) ? to + id.slice(from.length) : id;

function showFailure(error: unknown, fallback: string) {
  console.error(fallback, error);
  const message = errorMessage(error, fallback);
  toast.error(message, { id: message });
}

function patchSaved(listed: PageMetadata[], saved: Page): PageMetadata[] {
  return listed.map((page) =>
    page.id === saved.id
      ? {
          ...page,
          title: saved.title,
          preview: saved.preview,
          modified: saved.modified,
        }
      : page,
  );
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
      old.modified === page.modified &&
      old.created === page.created
      ? old
      : page;
  });
}

interface DeletedPages {
  pages: { id: string; key: string }[];
  openId: string | null;
  at: UndoPoint | null;
  withoutLine: unknown;
}

const CLEAN_ARCHIVE_EVERY_MS = 3_600_000;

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

interface PagesActionsContextValue {
  selectPage: (id: string) => Promise<void>;
  notePick: (id: string, query: string) => void;
  closePage: () => void;
  createPage: () => Promise<boolean>;
  createSubPage: (
    parentId: string,
    onCreated?: (id: string) => void,
  ) => Promise<boolean>;
  createLinkedSubPage: (
    parentId: string,
    title: string,
    onCreated: (id: string) => void,
  ) => Promise<boolean>;
  consumePendingNewPage: (id: string) => boolean;
  savePage: (
    content: string,
    pageId: string,
    onSaved?: (page: Page) => void,
  ) => Promise<void>;
  deletePages: (
    ids: string[],
    options?: { lineRemoved: boolean },
  ) => Promise<void>;
  undoDelete: () => Promise<boolean>;
  deletedSinceLastEdit: () => boolean;
  loadArchive: () => Promise<ArchivedPage[]>;
  duplicatePage: (id: string) => Promise<boolean>;
  refreshPages: () => Promise<void>;
  reloadCurrentPage: () => Promise<void>;
  setWorkspace: (path: string) => Promise<boolean>;
  removeWorkspace: () => Promise<boolean>;
  pinPage: (id: string) => Promise<boolean>;
  unpinPage: (id: string) => Promise<boolean>;
  movePage: (id: string, parentId: string) => Promise<boolean>;
  orderPages: (ids: string[]) => Promise<boolean>;
  changePages: (
    failure: string,
    change: (current: (id: string) => string) => Promise<void>,
  ) => Promise<boolean>;
}

const PagesDataContext = createContext<PagesDataContextValue | null>(null);
const PagesActionsContext = createContext<PagesActionsContextValue | null>(
  null,
);

export function PagesProvider({ children }: { children: ReactNode }) {
  const {
    settings,
    current: currentSettings,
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

  const writtenRef = useRef(new Map<string, string>());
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
  const deletedRef = useRef<DeletedPages[]>([]);
  const undoQueueRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const pickRef = useRef<{ id: string; query: string } | null>(null);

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
      const moves = followMoves();
      try {
        try {
          await editorSave.current?.flush();
        } finally {
          moves.stop();
        }
        await change(moves.newIdOf);
        return true;
      } catch (err) {
        showFailure(err, failure);
        return false;
      }
    },
    [],
  );

  const notePick = useCallback((id: string, query: string) => {
    pickRef.current = { id, query };
  }, []);

  const selectPage = useCallback(async (id: string) => {
    const requestId = ++selectRequestIdRef.current;
    const pick = pickRef.current?.id === id ? pickRef.current.query : undefined;
    pickRef.current = null;
    pagesService
      .recordPageOpen(id, pick)
      .catch((err: unknown) =>
        console.error("Could not record the page in search history.", err),
      );
    try {
      if (pendingNewPageIdRef.current !== id) {
        pendingNewPageIdRef.current = null;
      }
      selectedPageIdRef.current = id;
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
      await refreshPages();
      emitPageEvent({ type: "created", id: page.id });
      onCreated?.(page.id);
      setCurrentPage(page);
      setSelectedPageId(page.id);
    },
    [refreshPages],
  );

  const createSubPage = useCallback(
    (parentId: string, onCreated?: (id: string) => void) =>
      mutate("Could not create the page. Try again.", async (current) => {
        const page = await pagesService.createPage(current(parentId));
        await openCreated(page, true, onCreated);
      }),
    [mutate, openCreated],
  );

  const createLinkedSubPage = useCallback(
    (parentId: string, title: string, onCreated: (id: string) => void) =>
      mutate("Could not create the page. Try again.", async (current) => {
        const page = await pagesService.createPage(current(parentId), title);
        onCreated(page.id);
        await refreshPages();
      }),
    [mutate, refreshPages],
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
      if (id !== oldId) {
        selectRequestIdRef.current += 1;
        setSelectedPageId(id);
        setCurrentPage(page);
      } else if (page.content !== loaded) {
        setCurrentPage(page);
        setReloadVersion((v) => v + 1);
      }
    },
    [],
  );

  const savePage = useCallback(
    async (content: string, pageId: string, onSaved?: (page: Page) => void) => {
      writtenRef.current.set(pageId, content);
      try {
        const updated = await pagesService.savePage(pageId, content);
        writtenRef.current.set(updated.id, updated.content);
        onSaved?.(updated);

        if (updated.id !== pageId) {
          emitPageEvent({
            type: "moved",
            newIdOf: movedFrom(pageId, updated.id),
          });
        }

        setHasExternalChanges(false);

        setSelectedPageId((prevId) => {
          if (prevId === pageId) {
            setCurrentPage(updated);
            return updated.id;
          }
          return prevId;
        });

        const prefix = `${pageId}/`;
        if (
          updated.id !== pageId &&
          selectedPageIdRef.current?.startsWith(prefix)
        ) {
          await followSelectedPage(movedFrom(pageId, updated.id));
        }

        if (updated.id === pageId) {
          setListed((prev) => patchSaved(prev, updated));
        } else {
          scheduleRefresh();
        }
      } catch (err) {
        showFailure(
          err,
          "Could not save the page. Check that the workspace folder still exists.",
        );
        throw err;
      }
    },
    [scheduleRefresh, followSelectedPage],
  );

  const deletePage = useCallback(
    (id: string, batch: DeletedPages) =>
      mutate("Could not delete the page. Try again.", async (current) => {
        const deleted = current(id);
        const isDeleted = (pageId: string) => isInside(pageId, deleted);
        const key = await pagesService.deletePage(deleted);
        if (key) batch.pages.push({ id: deleted, key });
        const openId = selectedPageIdRef.current;
        if (openId && isDeleted(openId)) batch.openId = openId;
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

  const deletePages = useCallback(
    async (ids: string[], options?: { lineRemoved: boolean }) => {
      const batch: DeletedPages = {
        pages: [],
        openId: null,
        at: null,
        withoutLine: options?.lineRemoved
          ? editorSave.current?.undoPoint()?.doc
          : null,
      };
      for (const id of ids) await deletePage(id, batch);
      editorSave.current?.endUndoStep();
      batch.at = editorSave.current?.undoPoint() ?? null;
      if (batch.pages.length > 0) deletedRef.current.push(batch);
    },
    [deletePage],
  );

  const deletedSinceLastEdit = useCallback(() => {
    const last = deletedRef.current[deletedRef.current.length - 1];
    const now = editorSave.current?.undoPoint();
    if (!last || !now) return false;
    const { at } = last;
    const depthThen = at && at.history === now.history ? at.depth : 0;
    return now.depth <= depthThen;
  }, []);

  const undoDelete = useCallback(() => {
    const restoreLast = async () => {
      const batch = deletedRef.current.pop();
      if (!batch) return false;
      const restored = await mutate(
        "Could not bring back the deleted page. Try again.",
        async () => {
          let reopenId: string | null = null;
          while (batch.pages.length > 0) {
            const page = batch.pages[batch.pages.length - 1];
            const id = await pagesService.restoreArchivedPage(page.key);
            batch.pages.pop();
            if (batch.openId && isInside(batch.openId, page.id)) {
              reopenId = movedFrom(page.id, id)(batch.openId);
            }
          }
          if (reopenId) {
            await openCreated(await pagesService.readPage(reopenId), false);
          } else {
            await refreshPages();
          }
          const doc = editorSave.current?.undoPoint()?.doc;
          if (doc && doc === batch.withoutLine) editorSave.current?.undo();
        },
      );
      if (!restored && batch.pages.length > 0) deletedRef.current.push(batch);
      return restored;
    };
    undoQueueRef.current = undoQueueRef.current.then(restoreLast);
    return undoQueueRef.current;
  }, [mutate, openCreated, refreshPages]);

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

  const loadArchive = useCallback(async () => {
    const batches = [...deletedRef.current];
    const archived = await pagesService.listArchivedPages();
    const keys = new Set(archived.map(({ key }) => key));
    for (const batch of batches) {
      batch.pages = batch.pages.filter(({ key }) => keys.has(key));
    }
    deletedRef.current = deletedRef.current.filter(
      ({ pages: deleted }) => deleted.length > 0,
    );
    return archived;
  }, []);

  const cleanArchive = useCallback(async () => {
    try {
      await pagesService.cleanArchive(currentSettings().archiveDays);
      await loadArchive();
    } catch (err) {
      console.error("Could not clean the archive.", err);
    }
  }, [currentSettings, loadArchive]);

  useEffect(() => {
    if (!workspace) return undefined;
    const timer = setInterval(
      () => void cleanArchive(),
      CLEAN_ARCHIVE_EVERY_MS,
    );
    return () => clearInterval(timer);
  }, [workspace, cleanArchive]);

  const loadWorkspace = useCallback(
    async (path: string) => {
      deletedRef.current = [];
      setWorkspaceState(path);
      setSelectedPageId(null);
      setCurrentPage(null);
      const [pagesList, , problems] = await Promise.all([
        pagesService.listPages(),
        reloadSettings(),
        pagesService.takeWorkspaceProblems(),
      ]);
      setListed(pagesList);
      for (const problem of problems) toast.error(problem, { id: problem });
      void cleanArchive();
    },
    [reloadSettings, cleanArchive],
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
        deletedRef.current = [];
        closePage();
        setListed([]);
        setWorkspaceState(null);
      }),
    [mutate, closePage],
  );

  const openFirstWorkspace = async () => {
    try {
      const start = await pagesService.mainWindowReady();
      if (start.workspace) await loadWorkspace(start.workspace);
      if (start.page) await selectPage(start.page);
    } catch (err) {
      showFailure(
        err,
        "Could not open the workspace. Check that the folder still exists.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  useTauriEvent(
    "set-workspace",
    (path) => void setWorkspace(path),
    () => void openFirstWorkspace(),
  );

  const isOwnContent = (id: string, content: string) =>
    content === currentPageRef.current?.content ||
    content === writtenRef.current.get(id);

  const checkOpenPageChanged = async (id: string) => {
    const requestId = selectRequestIdRef.current;
    const page = await pagesService.readPage(id).catch(() => null);
    if (requestId !== selectRequestIdRef.current) return;
    if (page && isOwnContent(id, page.content)) return;
    writtenRef.current.delete(id);
    void refreshPages();
    setHasExternalChanges(true);
  };

  useTauriEvent("file-change", ({ changedIds }) => {
    const currentId = selectedPageIdRef.current;
    if (changedIds.some((id) => id !== currentId)) void refreshPages();
    if (currentId && changedIds.includes(currentId)) {
      void checkOpenPageChanged(currentId);
    }
  });

  useTauriEvent("pages-changed", () => void refreshPages());

  useTauriEvent("select-page", (id) => {
    void refreshPages();
    void selectPage(id);
  });

  useTauriEvent("links-not-updated", (ids) => {
    const last = ids[ids.length - 1];
    const named =
      ids.length === 1 ? last : `${ids.slice(0, -1).join(", ")} and ${last}`;
    const files = ids.length === 1 ? "its file is" : "their files are";
    toast.error(
      `Links in ${named} could not be updated and still point to the old place. Check that ${files} not read-only, then fix the links.`,
    );
  });

  const ignoredPatterns = settings.ignoredPatterns;
  const listedIgnoredRef = useRef(ignoredPatterns);
  useEffect(() => {
    if (listedIgnoredRef.current === ignoredPatterns) return;
    listedIgnoredRef.current = ignoredPatterns;
    void settingsSettled().then(async () => {
      await refreshPages();
      try {
        await pagesService.rebuildSearchIndex();
      } catch (error) {
        toast.error(
          `Search may miss pages until the next restart: ${errorMessage(error, "the search index could not be rebuilt")}`,
        );
      }
    });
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
      notePick,
      closePage,
      createPage,
      createSubPage,
      createLinkedSubPage,
      consumePendingNewPage,
      savePage,
      deletePages,
      undoDelete,
      deletedSinceLastEdit,
      loadArchive,
      duplicatePage,
      refreshPages,
      reloadCurrentPage,
      setWorkspace,
      removeWorkspace,
      pinPage,
      unpinPage,
      movePage: movePageAction,
      orderPages,
      changePages: mutate,
    }),
    [
      selectPage,
      notePick,
      closePage,
      createPage,
      createSubPage,
      createLinkedSubPage,
      consumePendingNewPage,
      savePage,
      deletePages,
      undoDelete,
      deletedSinceLastEdit,
      loadArchive,
      duplicatePage,
      refreshPages,
      reloadCurrentPage,
      setWorkspace,
      removeWorkspace,
      pinPage,
      unpinPage,
      movePageAction,
      orderPages,
      mutate,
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
