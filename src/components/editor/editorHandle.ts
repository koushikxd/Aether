import { createHandle } from "../../lib/handle";
import type { PageExportId } from "./pageExport";

/** The open editor, for the keys and menus outside it. */
export interface EditorHandle {
  /** Puts the cursor in the page's text. */
  focus: () => void;
  /** Whether `node` is in the page's text, not the find bar or the source. */
  contains: (node: Node) => boolean;
  inFindBar: (node: Node) => boolean;
  /** Opens the find bar, with its replace row when `replace`. */
  find: (replace: boolean) => void;
  openLink: () => void;
  toggleSourceMode: () => void;
  openExportMenu: () => void;
  /** Copies or exports the page. False when it was cancelled or failed. */
  runExport: (id: PageExportId) => Promise<boolean>;
}

export const editorHandle = createHandle<EditorHandle>();
