import { useCallback } from "react";
import { usePagesActions } from "../../context/PagesContext";
import { isInside, parentOf } from "../../lib/pageIds";
import { onPageEvent } from "../../lib/pageEvents";
import { placedOrder, type PageNode, type PlaceSide } from "../../lib/pageTree";

export function usePlacePages(tree: PageNode[]) {
  const { movePage, orderPages } = usePagesActions();
  return useCallback(
    async (ids: string[], target: string, side: PlaceSide) => {
      if (ids.some((id) => isInside(target, id))) return false;
      const order = placedOrder(tree, ids, target, side);
      let follow = (id: string) => id;
      const stop = onPageEvent((event) => {
        if (event.type !== "moved") return;
        const before = follow;
        follow = (id) => event.newIdOf(before(id));
      });
      try {
        for (const id of ids) {
          const parent = follow(parentOf(target));
          if (
            parentOf(follow(id)) !== parent &&
            !(await movePage(follow(id), parent))
          ) {
            return false;
          }
        }
      } finally {
        stop();
      }
      return orderPages(order.map(follow));
    },
    [tree, movePage, orderPages],
  );
}
