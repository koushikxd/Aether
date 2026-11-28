import type { Editor, JSONContent } from "@tiptap/core";
import {
  mapAssetSrcs,
  PATH_ATTRS,
  withRelativeSrcs,
  type PageLocation,
} from "../../lib/assetPaths";
import { withoutEmptyTitle } from "./Title";

/** The page's markdown (or `doc`, a copy of its content) as saved to disk. */
export function editorMarkdown(
  editor: Editor,
  location: PageLocation | null,
  doc: JSONContent = editor.getJSON(),
): string {
  const manager = editor.storage.markdown?.manager;
  if (!manager) return editor.getText();
  // Clean up the nbsp entities TipTap writes for empty paragraphs (a line or
  // table cell of its own), keeping hand-written ones such as in <summary>
  return manager
    .serialize(withRelativeSrcs(withoutEmptyTitle(doc), location))
    .replace(/(?:&nbsp;|&#160;)(?=[ \t]*(?:\||$))/gm, " ");
}

/** Link hrefs, image srcs and file card hrefs, in document order. */
function targets(node: JSONContent, out: string[] = []): string[] {
  for (const mark of node.marks ?? []) {
    const href: unknown = mark.attrs?.href;
    if (mark.type === "link" && typeof href === "string") out.push(href);
  }
  const attr = node.type ? PATH_ATTRS[node.type] : undefined;
  const src: unknown = attr ? node.attrs?.[attr] : undefined;
  if (typeof src === "string") out.push(src);
  node.content?.forEach((child) => targets(child, out));
  return out;
}

/**
 * Old to new value of every link or file target that differs between two
 * parses of the same page, such as before and after the backend rewrote its
 * links for a rename.
 */
export function changedTargets(
  before: JSONContent,
  after: JSONContent,
): Map<string, string> {
  const old = targets(before);
  const now = targets(after);
  const changes = new Map<string, string>();
  if (old.length !== now.length) return changes;
  old.forEach((target, i) => {
    if (target !== now[i]) changes.set(target, now[i]);
  });
  return changes;
}

/** `doc` with the link and file targets in `changes` replaced. */
export function withChangedTargets(
  doc: JSONContent,
  changes: Map<string, string>,
): JSONContent {
  const changed = mapAssetSrcs(doc, (src) => changes.get(src) ?? src);
  const relink = (node: JSONContent): JSONContent => ({
    ...node,
    ...(node.marks && {
      marks: node.marks.map((mark) => {
        const href: unknown = mark.attrs?.href;
        const next = typeof href === "string" && changes.get(href);
        return mark.type === "link" && next
          ? { ...mark, attrs: { ...mark.attrs, href: next } }
          : mark;
      }),
    }),
    ...(node.content && { content: node.content.map(relink) }),
  });
  return relink(changed);
}
