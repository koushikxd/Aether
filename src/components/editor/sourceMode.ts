// Switching between the formatted editor and the markdown source keeps the
// reader in place: the top-level block at the top of the view and the one
// with the cursor are found on one side and shown on the other.
import type { Editor } from "@tiptap/core";

/** Indexes of top-level blocks: the one at the top of the view, and the one with the cursor. */
export interface Anchors {
  top: number;
  cursor: number;
}

/**
 * Character offsets where each top-level block starts in markdown. Blocks
 * are separated by blank lines, with awareness of code fences and ATX
 * headings.
 */
function blockOffsets(md: string): number[] {
  const offsets: number[] = [];
  let pos = 0;
  let prevBlank = true;
  let inCodeFence = false;

  for (const line of md.split("\n")) {
    const trimmed = line.trimStart();
    if (inCodeFence) {
      if (trimmed.startsWith("```")) inCodeFence = false;
    } else if (trimmed.startsWith("```")) {
      offsets.push(pos);
      inCodeFence = true;
      prevBlank = false;
    } else {
      const isBlank = trimmed === "";
      if (!isBlank && (prevBlank || trimmed.startsWith("#"))) {
        offsets.push(pos);
      }
      prevBlank = isBlank;
    }
    pos += line.length + 1;
  }
  return offsets;
}

/** ProseMirror position at the start of the Nth top-level block. */
function blockStart(editor: Editor, index: number): number {
  const { doc } = editor.state;
  const last = Math.max(0, Math.min(index, doc.childCount - 1));
  let pos = 1;
  for (let i = 0; i < last; i++) pos += doc.child(i).nodeSize;
  return pos;
}

function lineHeight(textarea: HTMLTextAreaElement): number {
  return parseFloat(getComputedStyle(textarea).lineHeight) || 20;
}

export function editorAnchors(
  editor: Editor,
  container: HTMLElement | null,
): Anchors {
  const { doc, selection } = editor.state;
  const blockAt = (pos: number) =>
    doc.resolve(Math.min(pos, doc.content.size)).index(0);
  let top = 0;
  if (container) {
    const rect = container.getBoundingClientRect();
    // posAtCoords can fail at the edges
    try {
      const pos = editor.view.posAtCoords({
        left: rect.left + rect.width / 2,
        top: rect.top + 10,
      });
      if (pos) top = blockAt(pos.pos);
    } catch {
      // Keep the first block
    }
  }
  let cursor = 0;
  try {
    cursor = blockAt(selection.from);
  } catch {
    // Keep the first block
  }
  return { top, cursor };
}

export function sourceAnchors(
  textarea: HTMLTextAreaElement,
  md: string,
): Anchors {
  const offsets = blockOffsets(md);
  const topLine = Math.floor(textarea.scrollTop / lineHeight(textarea));
  const lines = md.split("\n");
  let topOffset = 0;
  for (let i = 0; i < Math.min(topLine, lines.length); i++) {
    topOffset += lines[i].length + 1;
  }
  const anchors = { top: 0, cursor: 0 };
  offsets.forEach((offset, i) => {
    if (offset <= topOffset) anchors.top = i;
    if (offset <= textarea.selectionStart) anchors.cursor = i;
  });
  return anchors;
}

/** Focuses the textarea at the cursor's block and scrolls the top block up. */
export function showInSource(
  textarea: HTMLTextAreaElement,
  md: string,
  anchors: Anchors,
) {
  const offsets = blockOffsets(md);
  const cursorPos = offsets[anchors.cursor] ?? md.length;
  textarea.setSelectionRange(cursorPos, cursorPos);
  textarea.focus();
  const topOffset = offsets[anchors.top];
  if (topOffset !== undefined) {
    const linesBefore = md.slice(0, topOffset).split("\n").length - 1;
    textarea.scrollTop = linesBefore * lineHeight(textarea);
  }
}

/** Focuses the editor at the cursor's block and scrolls the top block up. */
export function showInEditor(
  editor: Editor,
  container: HTMLElement | null,
  anchors: Anchors,
) {
  editor.commands.focus(blockStart(editor, anchors.cursor));
  if (!container) return;
  // coordsAtPos can fail while the view is not fully rendered
  try {
    container.scrollTop = 0;
    const coords = editor.view.coordsAtPos(blockStart(editor, anchors.top));
    container.scrollTop = coords.top - container.getBoundingClientRect().top;
  } catch {
    // Leave it at the top
  }
}
