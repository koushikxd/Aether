import { useCallback } from "react";
import { usePages } from "../../context/PagesContext";
import { useTabs } from "../../context/TabsContext";
import { useLatest } from "../editor/useLatest";

export type SetPageIds = React.Dispatch<React.SetStateAction<Set<string>>>;

/**
 * Click handler for a sidebar page row. `orderedIds` is the order the rows
 * show in, for Shift+click ranges. `selecting` is selection mode.
 */
export function usePageRowClick(
  orderedIds: readonly string[],
  selecting: boolean,
  setSelectedIds: SetPageIds,
) {
  const { selectedPageId, selectPage } = usePages();
  const { openInNewTab } = useTabs();
  // Read at click time, so the handler stays the same as rows collapse or the
  // selection moves and a large tree's memoized rows skip re-rendering
  const latestRef = useLatest({ orderedIds, selecting, selectedPageId });
  return useCallback(
    (pageId: string, event: React.MouseEvent) => {
      const now = latestRef.current;
      if (event.metaKey || event.ctrlKey) {
        openInNewTab(pageId);
        return;
      }
      if (event.shiftKey) {
        const from = now.selectedPageId
          ? now.orderedIds.indexOf(now.selectedPageId)
          : -1;
        const to = now.orderedIds.indexOf(pageId);
        setSelectedIds(
          new Set(
            from === -1
              ? [pageId]
              : now.orderedIds.slice(
                  Math.min(from, to),
                  Math.max(from, to) + 1,
                ),
          ),
        );
        return;
      }
      if (now.selecting) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (!next.delete(pageId)) next.add(pageId);
          return next;
        });
        return;
      }
      void selectPage(pageId);
    },
    [latestRef, selectPage, openInNewTab, setSelectedIds],
  );
}
