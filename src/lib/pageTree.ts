import type { PageMetadata, PageOrder } from "../types/page";
import { leafOf, parentOf } from "./pageIds";

export interface PageNode {
  page: PageMetadata;
  children: PageNode[];
}

export type PlaceSide = "before" | "after";

function sortLevels(nodes: PageNode[], order: PageOrder) {
  const rank = (node: PageNode) => order[node.page.id] ?? -1;
  nodes.sort((a, b) => rank(a) - rank(b) || b.page.modified - a.page.modified);
  for (const node of nodes) sortLevels(node.children, order);
}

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
