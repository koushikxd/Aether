import { createHandle } from "../lib/handle";

export interface UndoPoint {
  editor: unknown;
  depth: number;
}

export interface EditorSave {
  flush: () => Promise<void>;
  settle: (onHeld: () => void) => Promise<void>;
  undoPoint: () => UndoPoint | null;
  endUndoStep: () => void;
}

export const editorSave = createHandle<EditorSave>();
