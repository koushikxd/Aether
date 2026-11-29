import type { Editor, JSONContent } from "@tiptap/core";
import type { Slice } from "@tiptap/pm/model";

// Common markdown forms: headings, lists, quotes, fences, links, images,
// emphasis, rules, tables, and block math
const MARKDOWN =
  /^#{1,6}\s|^\s*[-*+]\s|^\s*\d+\.\s|^\s*>\s|```|^\s*\[.*\]\(.*\)|^\s*!\[|\*\*.*\*\*|__.*__|~~.*~~|^\s*[-*_]{3,}\s*$|^\|.+\||\$\$[\s\S]+?\$\$/m;

/** Copied text is the selection's markdown, not its plain text. */
export function clipboardMarkdown(editor: Editor | null, slice: Slice): string {
  const fallback = slice.content.textBetween(0, slice.content.size, "\n\n");
  const manager = editor?.storage.markdown?.manager;
  if (!editor || !manager) return fallback;
  try {
    const doc = editor.schema.topNodeType.create(null, slice.content);
    return manager.serialize(doc.toJSON());
  } catch {
    return fallback;
  }
}

/**
 * A pasted image goes to `pasteImage`; pasted text that looks like markdown
 * is parsed into blocks. Returns false to let the editor paste it as is.
 */
export function handlePaste(
  editor: Editor | null,
  event: ClipboardEvent,
  pasteImage: (blob: Blob) => void,
  parse: (markdown: string) => JSONContent | null,
): boolean {
  const data = event.clipboardData;
  if (!data) return false;

  const image = Array.from(data.items)
    .find((item) => item.type.startsWith("image/"))
    ?.getAsFile();
  if (image) {
    pasteImage(image);
    return true;
  }

  const text = data.getData("text/plain");
  if (!text || !MARKDOWN.test(text) || !editor) return false;
  try {
    const content = parse(text);
    if (!content) return false;
    editor.commands.insertContent(content);
    return true;
  } catch {
    return false;
  }
}
