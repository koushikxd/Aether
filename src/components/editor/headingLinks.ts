import type { Node as PMNode } from "@tiptap/pm/model";
import { toast } from "sonner";
import { headingLinkUrl, type PageLocation } from "../../lib/assetPaths";
import { errorMessage } from "../../lib/errors";
import { headingSlugs } from "../../lib/headings";
import { copyToClipboard } from "../../services/system";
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
