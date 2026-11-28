import { createHandle } from "../../lib/handle";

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
}>();
