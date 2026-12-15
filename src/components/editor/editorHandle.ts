import { createHandle } from "../../lib/handle";
import type { PageExportId } from "./pageExport";
import type { OutlineReader } from "./pageOutline";

export interface EditorHandle {
  focus: () => void;
  contains: (node: Node) => boolean;
  inFindBar: (node: Node) => boolean;
  find: (replace: boolean) => void;
  openLink: () => void;
  toggleSourceMode: () => void;
  restore: (markdown: string) => void;
  outline: OutlineReader;
  openExportMenu: () => void;
  runExport: (id: PageExportId) => Promise<boolean>;
}

export const editorHandle = createHandle<EditorHandle>();
