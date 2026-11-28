// Pure checks of buildPageTree in src/lib/pageTree.ts for a case the E2E fake
// cannot reach: a page whose parent is missing from the page list (the backend
// lists a bare page for every folder). Runs in Node, no browser.
import { expect, test } from "@playwright/test";
import { buildPageTree, type PageNode } from "../../src/lib/pageTree";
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
