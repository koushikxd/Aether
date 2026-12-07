import { expect, test } from "@playwright/test";
import {
  buildPageTree,
  placedOrder,
  sameRows,
  sortPinned,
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

test("ranked sub-pages come first, then the unranked ones, oldest created first", () => {
  const tree = buildPageTree(
    [
      page("P", 0),
      page("P/Late", 9),
      page("P/Early", 1),
      page("P/Second", 5),
      page("P/First", 7),
    ],
    { "P/First": 0, "P/Second": 1 },
  );
  expect(shape(tree[0].children)).toEqual([
    ["P/First", []],
    ["P/Second", []],
    ["P/Early", []],
    ["P/Late", []],
  ]);
});

test("ranked pages follow their ranks, below the unranked pages, which stay newest created first", () => {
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

test("a sort other than Manual orders only the top level, by name, created, or last edited, either way", () => {
  const pages = [
    page("banana", 1, 30),
    page("Apple", 3, 10),
    page("Cherry", 2, 20),
    page("Cherry/Z", 1),
    page("Cherry/A", 2),
  ];
  const top = (
    by: "name" | "created" | "modified",
    direction: "asc" | "desc",
  ) =>
    buildPageTree(pages, { Cherry: 0 }, { by, direction }).map(
      (node) => node.page.id,
    );

  expect(top("name", "asc")).toEqual(["Apple", "banana", "Cherry"]);
  expect(top("name", "desc")).toEqual(["Cherry", "banana", "Apple"]);
  expect(top("created", "desc")).toEqual(["Apple", "Cherry", "banana"]);
  expect(top("created", "asc")).toEqual(["banana", "Cherry", "Apple"]);
  expect(top("modified", "desc")).toEqual(["banana", "Cherry", "Apple"]);
  expect(
    shape(
      buildPageTree(pages, {}, { by: "name", direction: "asc" })[2].children,
    ),
  ).toEqual([
    ["Cherry/Z", []],
    ["Cherry/A", []],
  ]);
});

test("pinned pages sort by date pinned, falling back to their list order, or by name, created, or last edited", () => {
  const pages = [
    page("A", 3, 1),
    page("B", 1, 3),
    page("C", 2, 2),
    page("D", 9),
  ];
  const ids = (
    by: "pinned" | "name" | "created" | "modified",
    direction: "asc" | "desc",
  ) =>
    sortPinned(pages, ["C", "A", "B"], { B: 50 }, { by, direction }).map(
      (p) => p.id,
    );

  expect(ids("pinned", "asc")).toEqual(["C", "A", "B"]);
  expect(ids("pinned", "desc")).toEqual(["B", "A", "C"]);
  expect(ids("name", "asc")).toEqual(["A", "B", "C"]);
  expect(ids("created", "desc")).toEqual(["A", "C", "B"]);
  expect(ids("modified", "desc")).toEqual(["B", "C", "A"]);
});
