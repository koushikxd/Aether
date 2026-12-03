import { createHandle } from "../../lib/handle";
import type { PlaceSide } from "../../lib/pageTree";

/** The tree, for code outside it: the app's keys, drops, and the editor's focus. */
export const pageList = createHandle<{
  /** Selects the visible row `delta` rows from the selected one, wrapping, and focuses the tree. */
  step: (delta: 1 | -1) => void;
  focus: () => void;
  blur: () => void;
  hasFocus: () => boolean;
  contains: (node: Node) => boolean;
  /** Shows `id`'s sub-pages, expanding it and every page above it. */
  expand: (id: string) => void;
  /**
   * Moves the pages `ids` to the level of row `target` and puts them on
   * `side` of it. Resolves to whether they got there.
   */
  place: (ids: string[], target: string, side: PlaceSide) => Promise<boolean>;
}>();
