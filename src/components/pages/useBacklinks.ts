import { useEffect, useState } from "react";
import { usePagesData } from "../../context/PagesContext";
import { listBacklinks, type Backlinks } from "../../services/pages";

const NONE: Backlinks = { total: 0, pages: [] };

export function backlinksLabel(total: number): string {
  return total === 1 ? "1 backlink" : `${total} backlinks`;
}

export function useBacklinks(pageId: string): Backlinks {
  const { pages } = usePagesData();
  const [found, setFound] = useState({ pageId, backlinks: NONE });

  useEffect(() => {
    let current = true;
    listBacklinks(pageId).then(
      (backlinks) => {
        if (current) setFound({ pageId, backlinks });
      },
      (err: unknown) => console.error("Could not list the backlinks.", err),
    );
    return () => {
      current = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- pages is an intentional refetch trigger: any edit, move or delete can change who links here
  }, [pageId, pages]);

  return found.pageId === pageId ? found.backlinks : NONE;
}
