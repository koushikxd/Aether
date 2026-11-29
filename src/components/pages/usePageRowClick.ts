import { useCallback } from "react";
import { usePages } from "../../context/PagesContext";
import { useTabs } from "../../context/TabsContext";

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
  return useCallback(
    (pageId: string, event: React.MouseEvent) => {
      if (event.metaKey || event.ctrlKey) {
        openInNewTab(pageId);
        return;
      }
      if (event.shiftKey) {
        const from = selectedPageId ? orderedIds.indexOf(selectedPageId) : -1;
        const to = orderedIds.indexOf(pageId);
        setSelectedIds(
          new Set(
            from === -1
              ? [pageId]
              : orderedIds.slice(Math.min(from, to), Math.max(from, to) + 1),
          ),
        );
        return;
      }
      if (selecting) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (!next.delete(pageId)) next.add(pageId);
          return next;
        });
        return;
      }
      void selectPage(pageId);
    },
    [
      orderedIds,
      selecting,
      selectedPageId,
      selectPage,
      openInNewTab,
      setSelectedIds,
    ],
  );
}
