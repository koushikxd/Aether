import type { Node as PMNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { toast } from "sonner";
import {
  headingLinkUrl,
  linkedHeading,
  linkedPageId,
  type PageLocation,
} from "../../lib/assetPaths";
import { errorMessage } from "../../lib/errors";
import { headingSlugs } from "../../lib/headings";
import { copyToClipboard } from "../../services/system";
import type { HeadingRename } from "../../types/generated/HeadingRename";
import { blockText } from "./clipboard";
import { escapeMarkdownText } from "./markdown";

interface Heading {
  pos: number;
  text: string;
}

export function headingsIn(doc: PMNode): Heading[] {
  const headings: Heading[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "heading") {
      headings.push({ pos, text: blockText(node).trim() });
    }
    return !node.isTextblock;
  });
  return headings;
}

export const headingTexts = (doc: PMNode) =>
  headingsIn(doc).map(({ text }) => text);

export function headingAtCaret({ selection }: EditorState): number | null {
  const { $from } = selection;
  return $from.parent.type.name === "heading" ? $from.before() : null;
}

export function headingPos(doc: PMNode, slug: string): number | null {
  const at = headingSlugs(headingTexts(doc)).indexOf(slug);
  return at === -1 ? null : headingsIn(doc)[at].pos;
}

export function headingSlugAt(doc: PMNode, pos: number): string | null {
  const at = headingsIn(doc).findIndex((heading) => heading.pos === pos);
  return headingSlugs(headingTexts(doc))[at] || null;
}

export async function copyHeadingLink(
  doc: PMNode,
  pos: number,
  location: PageLocation,
) {
  const slug = headingSlugAt(doc, pos);
  const text = headingsIn(doc).find((heading) => heading.pos === pos)?.text;
  if (!slug || !text) return;
  try {
    await copyToClipboard(
      `[${escapeMarkdownText(text)}](${headingLinkUrl(location, slug)})`,
    );
    toast.success("Link to heading copied");
  } catch (error) {
    toast.error(errorMessage(error, "Could not copy the link. Try again."));
  }
}

export function renameOwnLinks(
  tr: Transaction,
  pageId: string,
  renamed: HeadingRename[],
) {
  tr.doc.descendants((node, pos) => {
    const link = node.marks.find((mark) => mark.type.name === "link");
    const href: unknown = link?.attrs.href;
    if (!link || typeof href !== "string") return;
    const slug = linkedHeading(href);
    const isOwn = href.startsWith("#") || linkedPageId(href, pageId) === pageId;
    const heading = isOwn && renamed.find(({ from }) => from === slug);
    if (!heading) return;
    const marks = link.removeFromSet(node.marks).concat(
      link.type.create({
        ...link.attrs,
        href: `${href.split("#")[0]}#${heading.to}`,
      }),
    );
    const relinked =
      node.text === heading.fromText
        ? node.type.schema.text(heading.toText, marks)
        : node.mark(marks);
    tr.replaceWith(
      tr.mapping.map(pos),
      tr.mapping.map(pos + node.nodeSize),
      relinked,
    );
  });
}
