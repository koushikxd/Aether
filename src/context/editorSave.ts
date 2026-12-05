import { createHandle } from "../lib/handle";

export interface EditorSave {
  flush: () => Promise<void>;
  settle: (onHeld: () => void) => Promise<void>;
}

export const editorSave = createHandle<EditorSave>();
