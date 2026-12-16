import { expect, test } from "@playwright/test";
import { headingSlugs, renamedHeadings } from "../../src/lib/headings";

const slugChanges = (before: string[], after: string[]) =>
  renamedHeadings(before, after)?.map(({ from, to }) => [from, to]);

test("a heading's slug is the one GitHub gives it", () => {
  expect(
    headingSlugs([
      "Getting Started",
      "What's new in 2.0?",
      "snake_case & more",
      "Überblick",
      "設定",
      "🎉",
      "",
    ]),
  ).toEqual([
    "getting-started",
    "whats-new-in-20",
    "snake_case--more",
    "überblick",
    "設定",
    "",
    "",
  ]);
});

test("headings with the same text are numbered from the top, past taken names", () => {
  expect(headingSlugs(["Setup", "Setup", "Setup 1", "setup"])).toEqual([
    "setup",
    "setup-1",
    "setup-1-1",
    "setup-2",
  ]);
});

test("a changed heading is a rename", () => {
  expect(
    renamedHeadings(["Guide", "Setup", "Usage"], ["Guide", "Install", "Usage"]),
  ).toEqual([
    { from: "setup", to: "install", fromText: "Setup", toText: "Install" },
  ]);
});

test("adding, removing, or moving a heading renames nothing", () => {
  expect(slugChanges(["A", "B"], ["A", "New", "B"])).toEqual([]);
  expect(slugChanges(["A", "B", "C"], ["A", "C"])).toEqual([]);
  expect(slugChanges(["A", "B", "C"], ["B", "A", "C"])).toEqual([]);
});

test("links follow a heading whose number changes", () => {
  expect(slugChanges(["Intro", "Setup"], ["Setup", "Intro", "Setup"])).toEqual([
    ["setup", "setup-1"],
  ]);
});

test("a heading emptied before it is retyped is not finished", () => {
  expect(renamedHeadings(["Setup", "Usage"], ["", "Usage"])).toBeNull();
});
