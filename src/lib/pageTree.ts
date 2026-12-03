import type { PageMetadata } from "../types/page";
import { leafOf, parentOf } from "./pageIds";

/** A page and its sub-pages, newest first. */
export interface PageNode {
  page: PageMetadata;
  children: PageNode[];
}

function sortNewestFirst(nodes: PageNode[]) {
  nodes.sort((a, b) => b.page.modified - a.page.modified);
  for (const node of nodes) sortNewestFirst(node.children);
}

/**
 * Nests every page under its parent page (`Page/Child` under `Page`), newest
 * first at every level. A page whose parent is not in `pages` goes under
 * a stand-in page for that parent, so it stays reachable.
 */
export function buildPageTree(pages: PageMetadata[]): PageNode[] {
  const pageNodes = pages.map((page): PageNode => ({ page, children: [] }));
  const nodes = new Map(pageNodes.map((node) => [node.page.id, node]));
  const roots: PageNode[] = [];

  function place(node: PageNode) {
    const parentId = parentOf(node.page.id);
    if (!parentId) {
      roots.push(node);
      return;
    }
    let parent = nodes.get(parentId);
    if (!parent) {
      parent = {
        page: {
          id: parentId,
          title: leafOf(parentId),
          preview: "",
          modified: 0,
        },
        children: [],
      };
      nodes.set(parentId, parent);
      place(parent);
    }
    parent.children.push(node);
  }

  for (const node of pageNodes) place(node);
  sortNewestFirst(roots);
  return roots;
}

/** Ids of the rows a tree shows, top to bottom, skipping the sub-pages of pages not expanded. */
export function visiblePageIds(
  tree: PageNode[],
  expanded: Set<string>,
): string[] {
  const ids: string[] = [];
  function walk(nodes: PageNode[]) {
    for (const node of nodes) {
      ids.push(node.page.id);
      if (expanded.has(node.page.id)) walk(node.children);
    }
  }
  walk(tree);
  return ids;
}
