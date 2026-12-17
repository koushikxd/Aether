import { expect, test } from "@playwright/test";
import {
  buildPageTree,
  placedOrder,
  type PageNode,
} from "../../src/lib/pageTree";
import type { PageMetadata } from "../../src/types/page";

function page(id: string, created: number, modified = created): PageMetadata {
  return {
    id,
    title: id.split("/").pop() ?? id,
    preview: "",
    created,
    modified,
  };
}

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

test("a stand-in parent is shared by its pages and keeps them oldest created first", () => {
  const tree = buildPageTree([
    page("Work/Old", 1),
    page("Work/New", 3),
    page("Work/Mid", 2),
  ]);
  expect(shape(tree)).toEqual([
    [
      "Work",
      [
        ["Work/Old", []],
        ["Work/Mid", []],
        ["Work/New", []],
      ],
    ],
  ]);
});

test("several pages placed next to a row go there in the order given", () => {
  const tree = buildPageTree(
    [page("Plans", 1), page("Plans/A", 1), page("Plans/B", 1), page("Trip", 1)],
    { "Plans/A": 0, "Plans/B": 1 },
  );
  expect(placedOrder(tree, ["Trip", "Plans/B"], "Plans/A", "before")).toEqual([
    "Trip",
    "Plans/B",
    "Plans/A",
  ]);
});

test("a sort other than Manual leaves sub-pages in Manual order", () => {
  const tree = buildPageTree(
    [page("Cherry", 2), page("Cherry/Z", 1), page("Cherry/A", 2)],
    {},
    { by: "name", direction: "asc" },
  );
  expect(shape(tree[0].children)).toEqual([
    ["Cherry/Z", []],
    ["Cherry/A", []],
  ]);
});
