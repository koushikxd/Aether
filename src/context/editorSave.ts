import { createHandle } from "../lib/handle";

export interface UndoPoint {
  history: unknown;
  depth: number;
  doc: unknown;
}

export interface EditorSave {
  flush: () => Promise<void>;
  settle: (onHeld: () => void) => Promise<void>;
  undoPoint: () => UndoPoint | null;
  undo: () => void;
  endUndoStep: () => void;
}

export const editorSave = createHandle<EditorSave>();
