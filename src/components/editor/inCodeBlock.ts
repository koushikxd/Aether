import type { Editor } from "@tiptap/core";

export function inCodeBlock(editor: Editor): boolean {
  return editor.state.selection.$from.parent.type.spec.code === true;
}
