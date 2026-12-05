import type { Editor, JSONContent } from "@tiptap/core";
import {
  mapAssetSrcs,
  PATH_ATTRS,
  withRelativeSrcs,
  type PageLocation,
} from "../../lib/assetPaths";
import { withoutEmptyTitle } from "./Title";

function withoutTrailingEmptyLines(doc: JSONContent): JSONContent {
  const content = doc.content ?? [];
  let end = content.length;
  while (
    end > 0 &&
    content[end - 1].type === "paragraph" &&
    !content[end - 1].content?.length
  ) {
    end--;
  }
  return end === content.length
    ? doc
    : { ...doc, content: content.slice(0, end) };
}

export function editorMarkdown(
  editor: Editor,
  location: PageLocation | null,
  doc: JSONContent = editor.getJSON(),
): string {
  const manager = editor.storage.markdown?.manager;
  if (!manager) return editor.getText();
  return manager
    .serialize(
      withRelativeSrcs(
        withoutTrailingEmptyLines(withoutEmptyTitle(doc)),
        location,
      ),
    )
    .replace(/(?:&nbsp;|&#160;)(?=[ \t]*(?:\||$))/gm, " ");
}

const WORD_CHAR = /[\p{L}\p{N}]/u;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

export function escapeMarkdownText(text: string): string {
  return text.replace(/[\\`*_[\]~&<>]/g, (char, i: number) => {
    const before = text[i - 1] ?? "";
    const after = text[i + 1] ?? "";
    switch (char) {
      case "_":
        return WORD_CHAR.test(before) && WORD_CHAR.test(after) ? "_" : "\\_";
      case "\\":
        return after && !ASCII_PUNCTUATION.test(after) ? "\\" : "\\\\";
      case "&":
        return /^&(?:#\d+|#x[\da-f]+|\w+);/i.test(text.slice(i))
          ? "&amp;"
          : "&";
      case "<":
        return !after || /[a-z/!?]/i.test(after) ? "&lt;" : "<";
      case ">":
        return !before || before === "\n" ? "&gt;" : ">";
      default:
        return `\\${char}`;
    }
  });
}

export function isAutolink(text: string, href: string): boolean {
  if (/^(?:https?:\/\/|www\.)\S+$/i.test(text)) {
    return href === text || href === `http://${text}`;
  }
  return (
    /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(text) && href === `mailto:${text}`
  );
}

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
