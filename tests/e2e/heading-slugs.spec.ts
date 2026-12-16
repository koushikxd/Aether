import { expect, test } from "@playwright/test";
import { headingSlugs } from "../../src/lib/headings";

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
