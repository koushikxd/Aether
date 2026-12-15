import type { Node as PMNode } from "@tiptap/pm/model";
import { isHistoryTransaction } from "@tiptap/pm/history";
import type { Transaction } from "@tiptap/pm/state";
import { linkedPageId } from "../../lib/assetPaths";
import { parentOf } from "../../lib/pageIds";

function linkedPage(node: PMNode, pageId: string): string | null {
  const href: unknown = node.marks.find((mark) => mark.type.name === "link")
    ?.attrs.href;
  return typeof href === "string" ? linkedPageId(href, pageId) : null;
}

function subPageOfLine(line: PMNode, pageId: string): string | null {
  const id = line.firstChild && linkedPage(line.firstChild, pageId);
  if (!id || parentOf(id) !== pageId) return null;
  const onlyThisLink = line.children.every(
    (child) => linkedPage(child, pageId) === id,
  );
  return onlyThisLink ? id : null;
}

export function removedSubPages(
  tr: Transaction,
  pageId: string,
): { ids: string[]; pos: number } | null {
  const uiEvent: unknown = tr.getMeta("uiEvent");
  if (uiEvent === "cut" || uiEvent === "restore" || isHistoryTransaction(tr)) {
    return null;
  }
  const removed = new Set<string>();
  let pos = 0;
  tr.mapping.maps.forEach((map, step) => {
    map.forEach((from, to) => {
      if (from === to) return;
      tr.docs[step].nodesBetween(from, to, (node) => {
        if (!node.isTextblock) return true;
        const id = subPageOfLine(node, pageId);
        if (id) {
          removed.add(id);
          pos = tr.mapping.slice(step).map(from);
        }
        return false;
      });
    });
  });
  if (removed.size === 0) return null;
  tr.doc.descendants((node) => {
    const id = linkedPage(node, pageId);
    if (id) removed.delete(id);
  });
  return removed.size > 0 ? { ids: [...removed], pos } : null;
}
