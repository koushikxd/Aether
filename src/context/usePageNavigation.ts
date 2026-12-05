import { useMemo, useState } from "react";
import { usePagesData } from "./PagesContext";
import { useTabs } from "./TabsContext";
import { usePersistedPageIds } from "./usePersisted";
import { parentOf } from "../lib/pageIds";
import type { PageMetadata } from "../types/page";

const RECENT_LIMIT = 20;

export interface PageNavigation {
  recentPages: PageMetadata[];
  parentPageId: string | null;
  goBack?: () => void;
  goForward?: () => void;
}

export function usePageNavigation(): PageNavigation {
  const { pages, selectedPageId } = usePagesData();
  const { goBack, goForward } = useTabs();
  const [recentIds, setRecentIds] = usePersistedPageIds("recentPages");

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
