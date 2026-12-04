// Pure checks of buildPageTree and placedOrder in src/lib/pageTree.ts, for
// cases the E2E fake cannot reach: a page whose parent is missing from the
// page list (the backend lists a bare page for every folder), and exact
// modified times. Runs in Node, no browser.
import { expect, test } from "@playwright/test";
import {
  buildPageTree,
  placedOrder,
  sameRows,
  type PageNode,
} from "../../src/lib/pageTree";
import type { PageMetadata } from "../../src/types/page";

function page(id: string, modified: number): PageMetadata {
  return { id, title: id.split("/").pop() ?? id, preview: "", modified };
}

/** The tree as nested `[id, children]` pairs, in display order. */
function shape(nodes: PageNode[]): unknown[] {
  return nodes.map((node) => [node.page.id, shape(node.children)]);
}

test("a page whose parents are not listed nests under stand-ins for them", () => {
  const tree = buildPageTree([page("Top", 5), page("a/b/Deep", 9)]);
  expect(shape(tree)).toEqual([
    ["Top", []],
    ["a", [["a/b", [["a/b/Deep", []]]]]],
  ]);
  expect(tree[1].page.title).toBe("a");
  expect(tree[1].children[0].page.title).toBe("b");
});

test("a stand-in parent is shared by its pages and keeps them newest first", () => {
  const tree = buildPageTree([
    page("Work/Old", 1),
    page("Work/New", 3),
    page("Work/Mid", 2),
  ]);
  expect(shape(tree)).toEqual([
    [
      "Work",
      [
        ["Work/New", []],
        ["Work/Mid", []],
        ["Work/Old", []],
      ],
    ],
  ]);
});

test("ranked pages follow their ranks, below the unranked pages, which stay newest first", () => {
  const tree = buildPageTree(
    [page("A", 1), page("B", 2), page("C", 3), page("New", 4), page("Old", 0)],
    { A: 1, B: 0, C: 2 },
  );
  expect(shape(tree)).toEqual([
    ["New", []],
    ["Old", []],
    ["B", []],
    ["A", []],
    ["C", []],
  ]);
});

test("placing pages next to a row orders its level with their ids after the move", () => {
  const tree = buildPageTree(
    [page("Plans", 1), page("Plans/A", 1), page("Plans/B", 1), page("Trip", 1)],
    { "Plans/A": 0, "Plans/B": 1 },
  );
  expect(placedOrder(tree, ["Trip"], "Plans/B", "before")).toEqual([
    "Plans/A",
    "Trip",
    "Plans/B",
  ]);
  expect(placedOrder(tree, ["Plans/A"], "Plans/B", "after")).toEqual([
    "Plans/B",
    "Plans/A",
  ]);
  expect(placedOrder(tree, ["Trip", "Plans/B"], "Plans/A", "before")).toEqual([
    "Trip",
    "Plans/B",
    "Plans/A",
  ]);
});

test("sameRows tells apart only what a row shows: ids, titles, nesting, and order", () => {
  const tree = buildPageTree([page("A", 1), page("A/B", 1), page("C", 1)]);
  const saved = buildPageTree([page("A", 9), page("A/B", 9), page("C", 1)]);
  expect(sameRows(tree, saved)).toBe(true);

  const retitled = buildPageTree([page("A", 1), page("A/B", 1), page("C", 1)]);
  retitled[0].children[0].page.title = "Renamed";
  expect(sameRows(tree, retitled)).toBe(false);
  expect(sameRows(tree, buildPageTree([page("A", 1), page("A/B", 1)]))).toBe(
    false,
  );
  expect(
    sameRows(tree, buildPageTree([page("A", 1), page("C", 1), page("C/B", 1)])),
  ).toBe(false);
  expect(
    sameRows(
      tree,
      buildPageTree([page("A", 1), page("A/B", 1), page("C", 1)], {
        C: 0,
        A: 1,
      }),
    ),
  ).toBe(false);
});
