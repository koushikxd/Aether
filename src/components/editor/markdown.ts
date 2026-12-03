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

const WORD_CHAR = /[\p{L}\p{N}]/u;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

/**
 * `text` with only the characters escaped that would otherwise read as
 * markup, so text another app wrote, such as snake_case, Q&A or C:\Users,
 * saves as it was. A character at either end of `text` may touch markup in
 * the next node, so it is escaped.
 */
export function escapeMarkdownText(text: string): string {
  return text.replace(/[\\`*_[\]~&<>]/g, (char, i: number) => {
    const before = text[i - 1] ?? "";
    const after = text[i + 1] ?? "";
    switch (char) {
      // An underscore inside a word never starts or ends emphasis
      case "_":
        return WORD_CHAR.test(before) && WORD_CHAR.test(after) ? "_" : "\\_";
      // A backslash escapes only the punctuation after it
      case "\\":
        return after && !ASCII_PUNCTUATION.test(after) ? "\\" : "\\\\";
      case "&":
        return /^&(?:#\d+|#x[\da-f]+|\w+);/i.test(text.slice(i))
          ? "&amp;"
          : "&";
      // Only a < before a tag name, a closing slash, ! or ? opens HTML
      case "<":
        return !after || /[a-z/!?]/i.test(after) ? "&lt;" : "<";
      // A > starting a line would start a quote
      case ">":
        return !before || before === "\n" ? "&gt;" : ">";
      default:
        return `\\${char}`;
    }
  });
}

/** Whether a link reading `text` to `href` is written as a bare URL. */
export function isAutolink(text: string, href: string): boolean {
  if (/^(?:https?:\/\/|www\.)\S+$/i.test(text)) {
    return href === text || href === `http://${text}`;
  }
  return (
    /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(text) && href === `mailto:${text}`
  );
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
