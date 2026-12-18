import type {
  ClipboardEvent as ReactClipboardEvent,
  KeyboardEvent,
} from "react";
import type { Editor, JSONContent } from "@tiptap/core";
import type { Fragment, Node as PMNode, Slice } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import {
  withRelativeHeadingLinks,
  type PageLocation,
} from "../../lib/assetPaths";
import { isList } from "./blocks";
import { titleAt } from "./Title";

const MARKDOWN =
  /^#{1,6}\s|^\s*[-*+]\s|^\s*\d+\.\s|^\s*>\s|```|^\s*\[.*\]\(.*\)|^\s*!\[|\*\*.*\*\*|__.*__|~~.*~~|^\s*[-*_]{3,}\s*$|^\|.+\||\$\$[\s\S]+?\$\$/m;

const SEPARATORS: Record<string, string> = {
  bulletList: "\n",
  orderedList: "\n",
  taskList: "\n",
  listItem: "\n",
  taskItem: "\n",
  details: "\n",
  table: "\n",
  tableRow: "\t",
  tableCell: " ",
  tableHeader: " ",
};

const LEAF_TEXT: Record<string, string> = {
  wikilink: "pageTitle",
  fileCard: "name",
  image: "alt",
  inlineMath: "latex",
  blockMath: "latex",
};

function leafText(node: PMNode): string {
  if (node.type.name === "hardBreak") return "\n";
  const text: unknown = node.attrs[LEAF_TEXT[node.type.name]];
  return typeof text === "string" ? text : "";
}

export function blockText(node: PMNode): string {
  if (node.isTextblock) {
    return node.textBetween(0, node.content.size, "", leafText);
  }
  if (node.isLeaf) return leafText(node);
  return joinBlocks(node.content, SEPARATORS[node.type.name] ?? "\n\n");
}

function joinBlocks(blocks: Fragment, separator: string): string {
  const texts = blocks.content.map(blockText);
  return (separator === "\t" ? texts : texts.filter(Boolean)).join(separator);
}

export function clipboardText({ content }: Slice): string {
  const rows = content.firstChild?.type.name === "tableRow";
  return joinBlocks(content, rows ? "\n" : "\n\n");
}

function lineAtCaret({ doc, selection }: EditorState) {
  const { $from, empty } = selection;
  const { parent, parentOffset } = $from;
  if (!empty || !parent.isTextblock || parent.content.size === 0) return null;

  const start = $from.start();
  if (parent.type.spec.code) {
    const text = parent.textContent;
    const lineStart = text.lastIndexOf("\n", parentOffset - 1) + 1;
    const lineEnd = text.indexOf("\n", parentOffset);
    return lineEnd === -1
      ? { from: start + Math.max(lineStart - 1, 0), to: $from.end() }
      : { from: start + lineStart, to: start + lineEnd + 1 };
  }

  let depth = $from.depth;
  const container = $from.node(depth - 1);
  if (
    parent.type.name === "detailsSummary" ||
    container.type.spec.tableRole ||
    titleAt(doc).pos === $from.before()
  ) {
    return { from: start, to: $from.end() };
  }
  if (
    depth > 1 &&
    isList($from.node(depth - 2)) &&
    $from.index(depth - 1) === 0
  )
    depth -= 1;
  for (; depth > 1; depth -= 1) {
    const around = $from.node(depth - 1);
    if (around.childCount > 1) break;
    if (!isList(around) && around.type.name !== "blockquote") break;
  }
  return { from: $from.before(depth), to: $from.after(depth) };
}

export function allowLineCut(view: EditorView, event: Event): boolean {
  if (lineAtCaret(view.state)) event.preventDefault();
  return false;
}

export function cutLine(view: EditorView, event: ClipboardEvent): boolean {
  const line = lineAtCaret(view.state);
  if (!line || !event.clipboardData) return false;
  const { dom, text } = view.serializeForClipboard(
    view.state.doc.slice(line.from, line.to, true),
  );
  event.preventDefault();
  event.clipboardData.setData("text/html", dom.innerHTML);
  event.clipboardData.setData("text/plain", text);
  view.dispatch(
    view.state.tr
      .delete(line.from, line.to)
      .setMeta("uiEvent", "cut")
      .scrollIntoView(),
  );
  return true;
}

export function selectSourceLineToCut(
  event: KeyboardEvent<HTMLTextAreaElement>,
) {
  const { value, selectionStart, selectionEnd } = event.currentTarget;
  const cut = (event.metaKey || event.ctrlKey) && event.key === "x";
  if (!cut || selectionStart !== selectionEnd) return;
  const end = value.indexOf("\n", selectionStart);
  event.currentTarget.setSelectionRange(
    value.lastIndexOf("\n", selectionStart - 1) + 1,
    end === -1 ? value.length : end + 1,
  );
}

export function pasteHeadingLinkInSource(
  event: ReactClipboardEvent<HTMLTextAreaElement>,
  location: PageLocation | null,
) {
  const text = event.clipboardData.getData("text/plain");
  const relative = location ? withRelativeHeadingLinks(text, location) : text;
  if (relative === text) return;
  event.preventDefault();
  document.execCommand("insertText", false, relative);
}

export function handlePaste(
  editor: Editor | null,
  event: ClipboardEvent,
  pasteImage: (blob: Blob) => void,
  parse: (markdown: string) => JSONContent | JSONContent[] | null,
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

  if (data.getData("text/html").includes("data-pm-slice")) return false;

  const text = data.getData("text/plain");
  if (!text || !MARKDOWN.test(text) || !editor) return false;
  if (editor.state.selection.$from.parent.type.spec.code) return false;
  try {
    const content = parse(text);
    if (!content) return false;
    const chain = editor.chain().insertContent(content);
    (Array.isArray(content) ? chain.unsetMark("link") : chain).run();
    return true;
  } catch {
    return false;
  }
}
