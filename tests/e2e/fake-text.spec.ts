import { expect, test } from "@playwright/test";
import cases from "../../src-tauri/src/pages/display_titles.json" with { type: "json" };
import { displayTitle } from "./fake-text";

test("the fake backend shows titles the way the app does", () => {
  for (const [heading, shown] of cases) {
    expect(displayTitle(heading), heading).toBe(shown);
  }
});
