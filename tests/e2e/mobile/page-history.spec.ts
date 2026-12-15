import { expect, test } from "../app";

test("the page's sheet opens its history, a tap reads a version, and Restore puts it back", async ({
  app,
}) => {
  await app.page.addInitScript(() => {
    window.aetherFakeConflicts = { files: [] };
    window.aetherFakeVersions = [
      {
        commit: "a1",
        file: "Plan.md",
        title: "Plan",
        text: "# Plan\n\nFirst draft",
        committed: Date.UTC(2026, 0, 1, 12) / 1000,
      },
    ];
  });
  await app.seed({ "Plan.md": "# Plan\n\nSecond draft" });
  await app.open("Plan");
  const history = app.page.getByRole("alertdialog");
  const version = history.getByRole("button", { name: /Jan 1, 2026/ });

  await app.page.getByRole("button", { name: "More options" }).tap();
  await app.page.getByRole("button", { name: "Page history" }).tap();
  await version.tap();
  await expect(history).toContainText("First draft");
  await app.page.keyboard.press("Escape");
  await expect(version).toBeVisible();
  await version.tap();
  await history.getByRole("button", { name: "Restore" }).tap();

  await expect(history).toHaveCount(0);
  await expect
    .poll(() => app.savedMarkdown("Plan"))
    .toBe("# Plan\n\nFirst draft");
});
