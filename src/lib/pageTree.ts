import type { PageMetadata, PageOrder } from "../types/page";
import { leafOf, parentOf } from "./pageIds";

/** A page and its sub-pages, in sidebar order. */
export interface PageNode {
  page: PageMetadata;
  children: PageNode[];
}

/** Where a dropped page goes next to a row. */
export type PlaceSide = "before" | "after";

function sortLevels(nodes: PageNode[], order: PageOrder) {
  const rank = (node: PageNode) => order[node.page.id] ?? -1;
  nodes.sort((a, b) => rank(a) - rank(b) || b.page.modified - a.page.modified);
  for (const node of nodes) sortLevels(node.children, order);
}

/**
 * Nests every page under its parent page (`Page/Child` under `Page`). At
 * every level, pages without a rank in `order` come first, newest first,
 * then the ranked ones by rank. A page whose parent is not in `pages` goes
 * under a stand-in page for that parent, so it stays reachable.
 */
export function buildPageTree(
  pages: PageMetadata[],
  order: PageOrder = {},
): PageNode[] {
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
  sortLevels(roots, order);
  return roots;
}

/**
 * The ids of `target`'s level, in order, with the pages `ids` placed on
 * `side` of it. The placed pages keep the ids they have now: the caller
 * follows them to where its moves take them.
 */
export function placedOrder(
  tree: PageNode[],
  ids: readonly string[],
  target: string,
  side: PlaceSide,
): string[] {
  const parent = parentOf(target);
  let level = tree;
  for (const node of allNodes(tree)) {
    if (node.page.id === parent) level = node.children;
  }
  const rest = level
    .map((node) => node.page.id)
    .filter((id) => !ids.includes(id));
  rest.splice(rest.indexOf(target) + (side === "after" ? 1 : 0), 0, ...ids);
  return rest;
}

function* allNodes(nodes: PageNode[]): Generator<PageNode> {
  for (const node of nodes) {
    yield node;
    yield* allNodes(node.children);
  }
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

/** True when both trees show the same rows: the same ids and titles, in the same order. */
export function sameRows(a: PageNode[], b: PageNode[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (node, i) =>
        node.page.id === b[i].page.id &&
        node.page.title === b[i].page.title &&
        sameRows(node.children, b[i].children),
    )
  );
}
