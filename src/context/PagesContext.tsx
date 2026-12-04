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

/** Maps `from` and everything under `from/` (a page's sub-pages) to `to`. */
const movedFrom = (from: string, to: string) => (id: string) =>
  isInside(id, from) ? to + id.slice(from.length) : id;

/**
 * How long the watcher's report of a page the app just wrote counts as the
 * app's own write. The watcher reports a path 500 to 625 ms after its last
 * write; past the window, the report of our own save would look like another
 * program's edit, on a slow phone too.
 */
const OWN_WRITE_MS = 1500;

function showFailure(error: unknown, fallback: string) {
  console.error(fallback, error);
  toast.error(errorMessage(error, fallback));
}

/**
 * `next`, with `prev`'s object for every page that did not change. The list is
 * refreshed after every save, and in a large workspace re-rendering every
 * sidebar row then stalls typing.
 */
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

// Data and actions are separate contexts, so components that only call
// actions skip the re-renders of data changes.
interface PagesDataContextValue {
  /** Pinned pages first, then newest first. */
  pages: PageMetadata[];
  /** Pinned page ids, in the order they were pinned. */
  pinnedIds: Set<string>;
  selectedPageId: string | null;
  currentPage: Page | null;
  workspace: string | null;
  isLoading: boolean;
  hasExternalChanges: boolean;
  reloadVersion: number;
}

// Actions that change pages show their own failure as a toast and resolve
// to false then, so callers only act on success.
export type EditsSettler = (onHeld: () => void) => Promise<void>;

interface PagesActionsContextValue {
  selectPage: (id: string) => Promise<void>;
  /** Shows no page, which is the phone's home. */
  closePage: () => void;
  /** Creates a top-level page and opens it. */
  createPage: () => Promise<boolean>;
  /**
   * Creates a sub-page of `parentId` and opens it. `onCreated` runs with the
   * new id while the parent is still the open page.
   */
  createSubPage: (
    parentId: string,
    onCreated?: (id: string) => void,
  ) => Promise<boolean>;
  consumePendingNewPage: (id: string) => boolean;
  /** `onSaved` runs with the saved page before any state changes. */
  savePage: (
    content: string,
    pageId?: string,
    onSaved?: (page: Page) => void,
  ) => Promise<void>;
  /** Registers the editor's flush, which page changes await first. */
  setPendingSaveFlush: (flush: (() => Promise<void>) | null) => void;
  /** Registers how the editor saves every edit before Aether restarts. */
  setEditsSettler: (settle: EditsSettler | null) => void;
  /**
   * Resolves once every edit is saved. Edits waiting for the user to pick a
   * version wait for that choice first, and `onHeld` runs then.
   */
  settleEdits: EditsSettler;
  deletePage: (id: string) => Promise<boolean>;
  duplicatePage: (id: string) => Promise<boolean>;
  /** Lists the pages and pins again. */
  refreshPages: () => Promise<void>;
  reloadCurrentPage: () => Promise<void>;
  /** Opens the workspace at `path`: its pages, watcher, and settings. */
  setWorkspace: (path: string) => Promise<boolean>;
  /** Deletes the workspace from this device, on Android. */
  removeWorkspace: () => Promise<boolean>;
  pinPage: (id: string) => Promise<boolean>;
  unpinPage: (id: string) => Promise<boolean>;
  /** Moves the page under `parentId` ("" for the top level). */
  movePage: (id: string, parentId: string) => Promise<boolean>;
  /** Puts `ids`, the pages of one sidebar level, in that order. */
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
  // Derived here, so a pin reorders the list without listing the pages again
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
  // Bumped when the open page is read from disk again, so the editor replaces its content
  const [reloadVersion, setReloadVersion] = useState(0);

  // Page ids just written, until when their file-change events are our own
  const ownWritesRef = useRef(new Map<string, number>());
  // In-app moves waiting on the backend. The watcher reports the new paths
  // before the move returns its ids, and a list with them then would close
  // the moved pages' tabs, so refreshes wait until the last move returns.
  const movesInFlightRef = useRef(0);
  const refreshDeferredRef = useRef(false);
  const refreshTimeoutRef = useRef<number | null>(null);
  // Ref to access selectedPageId in file watcher without re-registering listener
  const selectedPageIdRef = useRef<string | null>(null);
  const currentPageRef = useRef<Page | null>(null);
  // Layout effect so async callbacks see the new values as soon as they commit
  useLayoutEffect(() => {
    selectedPageIdRef.current = selectedPageId;
    currentPageRef.current = currentPage;
  }, [selectedPageId, currentPage]);
  // Monotonic counter to ignore stale async page selection responses.
  const selectRequestIdRef = useRef(0);
  // Tracks the ID of a newly created page so Editor can focus its title.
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
      // The backend's pins follow renames, moves, and deletes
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

  // The caller emits the move's `moved` event right after this returns, before
  // a refresh started here can list the new paths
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

  /**
   * Runs a change to pages after the editor's pending save, so the two never
   * write the same path. A title edit in that save renames its page, so
   * `change` gets each id as it is after the save. Shows a failure as a
   * toast and resolves to false then.
   */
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
      // Set selected ID immediately for responsive UI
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
    // A read still in flight must not open its page again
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

  // Opens a page just written by a create or duplicate, in a new tab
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

  // Moves change page ids and can rewrite links inside the open page:
  // follow it to its new id, or reload it when its file changed.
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
        // A selectPage read for the old id must not replace this page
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
      // Use provided pageId (for flush saves) or fall back to the open page
      const savingPageId = pageId || currentPageRef.current?.id;
      if (!savingPageId) return;
      let updatedId: string | null = null;

      try {
        markOwnWrite(savingPageId);
        const updated = await pagesService.savePage(savingPageId, content);
        updatedId = updated.id;
        // The window starts again from the end of the write
        markOwnWrite(savingPageId);
        markOwnWrite(updated.id);
        onSaved?.(updated);

        // On a rename the backend moved its pins, and its sub-pages' pins, along
        if (updated.id !== savingPageId) {
          emitPageEvent({
            type: "moved",
            newIdOf: movedFrom(savingPageId, updated.id),
          });
        }

        // Clear external changes flag - if it was set by our own save, we want to ignore it
        setHasExternalChanges(false);

        // Only update state if we're still on the same page we started saving
        // This prevents race conditions when user switches pages during save
        setSelectedPageId((prevId) => {
          if (prevId === savingPageId) {
            setCurrentPage(updated);
            return updated.id;
          }
          return prevId;
        });

        // A renamed page took its sub-pages along, maybe the open one
        const prefix = `${savingPageId}/`;
        if (
          updated.id !== savingPageId &&
          selectedPageIdRef.current?.startsWith(prefix)
        ) {
          await followSelectedPage(movedFrom(savingPageId, updated.id));
        }

        // Schedule refresh with debounce - avoids blocking typing during rapid saves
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
        // A page's sub-pages, and their pins, go with it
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
        // A page's sub-pages move with it
        const newIdOf = movedFrom(from, newId);
        emitPageEvent({ type: "moved", newIdOf });
        await followSelectedPage(newIdOf);
        await refreshPages();
      }),
    [mutate, refreshPages, followSelectedPage, whileMoving],
  );

  // Shows the workspace the backend has open: its pages and settings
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

  // The CLI (`aether .`) opened a workspace in the backend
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
    // The editor reloads it, or holds its unsaved edits until the user picks a version
    const currentId = selectedPageIdRef.current;
    if (currentId && externalChanges.includes(currentId)) {
      setHasExternalChanges(true);
    }
  });

  // From the CLI, drag and drop, Open With, or an import from a preview window
  useTauriEvent("select-page", (id) => {
    // The sidebar shows a page just written there at once
    void refreshPages();
    void selectPage(id);
  });

  // Ignored folders change which pages there are. Lists once the write is
  // done, as the backend lists with the settings on disk.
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

/** Stable references: a consumer skips the re-renders of page data changes. */
export function usePagesActions() {
  const context = useContext(PagesActionsContext);
  if (!context) {
    throw new Error("usePagesActions must be used within a PagesProvider");
  }
  return context;
}

/** Re-renders on every page data change, like usePagesData. */
export function usePages() {
  const data = usePagesData();
  const actions = usePagesActions();
  return { ...data, ...actions };
}

/** Null outside a PagesProvider (the preview window). */
export function useOptionalPages() {
  const data = useContext(PagesDataContext);
  const actions = useContext(PagesActionsContext);
  if (!data || !actions) return null;
  return { ...data, ...actions };
}
