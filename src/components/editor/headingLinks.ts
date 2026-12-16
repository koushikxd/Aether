import type { Node as PMNode } from "@tiptap/pm/model";
import { headingSlugs } from "../../lib/headings";
import { blockText } from "./clipboard";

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
