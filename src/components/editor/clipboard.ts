import type { Editor, JSONContent } from "@tiptap/core";
import type { Fragment, Node as PMNode, Slice } from "@tiptap/pm/model";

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

function blockText(node: PMNode): string {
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

  if (data.getData("text/html").includes("data-pm-slice")) return false;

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
