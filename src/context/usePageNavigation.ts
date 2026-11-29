import { useEffect, useMemo, useState } from "react";
import { usePagesData } from "./PagesContext";
import { useTabs } from "./TabsContext";
import { usePersisted, savedStrings } from "./usePersisted";
import { onPageEvent } from "../lib/pageEvents";
import { parentOf } from "../lib/pageIds";
import type { PageMetadata } from "../types/page";

const RECENT_LIMIT = 20;

export interface PageNavigation {
  /** Opened pages, newest first, that still exist. Saved per workspace. */
  recentPages: PageMetadata[];
  /** The open page's parent page, when it is a sub-page. */
  parentPageId: string | null;
  /** The active tab's back; unset when there is nothing to go back to. */
  goBack?: () => void;
  /** The active tab's forward; unset when there is nothing to go forward to. */
  goForward?: () => void;
}

/**
 * Recent pages, fed by the selected page, and the active tab's back/forward.
 * Call once, in App, and pass the result down: each call keeps its own list.
 */
export function usePageNavigation(): PageNavigation {
  const { pages, selectedPageId } = usePagesData();
  const { goBack, goForward } = useTabs();
  const [recentIds, setRecentIds] = usePersisted("recentPages", savedStrings);

  const [prevSelectedId, setPrevSelectedId] = useState(selectedPageId);
  if (selectedPageId !== prevSelectedId) {
    setPrevSelectedId(selectedPageId);
    if (selectedPageId) {
      setRecentIds((ids) =>
        [selectedPageId, ...ids.filter((id) => id !== selectedPageId)].slice(
          0,
          RECENT_LIMIT,
        ),
      );
    }
  }

  // Renamed and moved pages keep their place, as tabs do
  useEffect(
    () =>
      onPageEvent((event) => {
        if (event.type === "moved") {
          setRecentIds((ids) => [...new Set(ids.map(event.newIdOf))]);
        } else if (event.type === "deleted") {
          setRecentIds((ids) => ids.filter((id) => !event.isDeleted(id)));
        }
      }),
    [setRecentIds],
  );

  const pagesById = useMemo(
    () => new Map(pages.map((page) => [page.id, page])),
    [pages],
  );

  const recentPages = useMemo(
    () => recentIds.flatMap((id) => pagesById.get(id) ?? []),
    [recentIds, pagesById],
  );

  const parentId = selectedPageId && parentOf(selectedPageId);
  const parentPageId = parentId && pagesById.has(parentId) ? parentId : null;

  return useMemo(
    () => ({
      recentPages,
      parentPageId,
      goBack,
      goForward,
    }),
    [recentPages, parentPageId, goBack, goForward],
  );
}
