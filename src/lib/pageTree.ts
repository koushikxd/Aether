import type { PageMetadata, PageOrder, PinnedAt } from "../types/page";
import { leafOf, parentOf } from "./pageIds";

export interface PageNode {
  page: PageMetadata;
  children: PageNode[];
}

export type PlaceSide = "before" | "after";

export type SortDirection = "asc" | "desc";
export type PageSortBy = "manual" | "name" | "created" | "modified";
export type PinnedSortBy = "pinned" | "name" | "created" | "modified";

export interface PageSort {
  by: PageSortBy;
  direction: SortDirection;
}

export interface PinnedSort {
  by: PinnedSortBy;
  direction: SortDirection;
}

export const MANUAL: PageSort = { by: "manual", direction: "asc" };
export const BY_DATE_PINNED: PinnedSort = { by: "pinned", direction: "asc" };

type Compare = (a: PageMetadata, b: PageMetadata) => number;

const names = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

const fields: Record<"name" | "created" | "modified", Compare> = {
  name: (a, b) => names.compare(a.title, b.title),
  created: (a, b) => a.created - b.created,
  modified: (a, b) => a.modified - b.modified,
};

function directed(compare: Compare, direction: SortDirection): Compare {
  return direction === "asc" ? compare : (a, b) => compare(b, a);
}

function manual(order: PageOrder, top: boolean): Compare {
  const unranked = top ? -1 : Infinity;
  const rank = (page: PageMetadata) => order[page.id] ?? unranked;
  return (a, b) =>
    rank(a) - rank(b) || (top ? b.created - a.created : a.created - b.created);
}

function sortTree(nodes: PageNode[], compare: Compare) {
  nodes.sort((a, b) => compare(a.page, b.page));
  for (const node of nodes) sortTree(node.children, compare);
}

export function buildPageTree(
  pages: PageMetadata[],
  order: PageOrder = {},
  sort: PageSort = MANUAL,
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
          created: 0,
        },
        children: [],
      };
      nodes.set(parentId, parent);
      place(parent);
    }
    parent.children.push(node);
  }

  for (const node of pageNodes) place(node);
  const top =
    sort.by === "manual"
      ? manual(order, true)
      : directed(fields[sort.by], sort.direction);
  roots.sort((a, b) => top(a.page, b.page));
  for (const root of roots) sortTree(root.children, manual(order, false));
  return roots;
}

export function sortPinned(
  pages: PageMetadata[],
  pinnedIds: readonly string[],
  pinnedAt: PinnedAt,
  sort: PinnedSort,
): PageMetadata[] {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const pinned = pinnedIds.flatMap((id) => byId.get(id) ?? []);
  if (sort.by === "pinned") {
    const at = (page: PageMetadata) => pinnedAt[page.id] ?? 0;
    const listed = new Map(pinnedIds.map((id, i) => [id, i]));
    const index = (page: PageMetadata) => listed.get(page.id) ?? 0;
    pinned.sort(
      directed((a, b) => at(a) - at(b) || index(a) - index(b), sort.direction),
    );
    return pinned;
  }
  pinned.sort(directed(fields[sort.by], sort.direction));
  return pinned;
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

export interface TreeRow {
  page: PageMetadata;
  depth: number;
  open?: boolean;
}

export function visibleRows(
  tree: PageNode[],
  expanded: Set<string>,
): TreeRow[] {
  const rows: TreeRow[] = [];
  function walk(nodes: PageNode[], depth: number) {
    for (const { page, children } of nodes) {
      const open = children.length > 0 ? expanded.has(page.id) : undefined;
      rows.push({ page, depth, open });
      if (open) walk(children, depth + 1);
    }
  }
  walk(tree, 0);
  return rows;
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
