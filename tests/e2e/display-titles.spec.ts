import { expect, test } from "./app";
// The cases Rust's display_title is tested on (pages::text tests), so the
// fake's copy of the rule and the app's rows stay in step with it.
import CASES from "../../src-tauri/src/pages/display_titles.json" with { type: "json" };

test("sidebar rows show page titles without markdown", async ({ app }) => {
  await app.seed(
    Object.fromEntries(
      CASES.map(([title], i) => [`Page ${i}.md`, `# ${title}\n`]),
    ),
  );
  for (const [, shown] of CASES) {
    await expect(app.row(shown)).toBeVisible();
  }
  await app.screenshot("display-titles");
});
