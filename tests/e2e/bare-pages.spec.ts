import { expect, test } from "./app";

// `Work/` has no `Work.md`, as a git clone or Finder can leave it.
test("a folder without its page file shows as a page that gets its file on the first edit", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({
    "Work/a.md": "# a\n\nInside work.",
  });

  await expect(app.row("Work")).toHaveAttribute("aria-expanded", "false");
  await app.expand("Work");
  expect(await app.indent("a")).toBeGreaterThan(await app.indent("Work"));

  await app.open("Work");
  await expect(app.editor.locator("h1")).toHaveText("Work");
  await app.screenshot("bare-page-open");
  // Past the autosave delay: opening the page writes nothing
  await app.page.clock.runFor(1000);
  expect(await app.file("Work.md")).toBeUndefined();

  await app.editor.locator("h1").click();
  await app.page.keyboard.press("End");
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("Plans");
  await expect.poll(() => app.file("Work.md")).toMatch(/^# Work\n\nPlans\s*$/);
  expect(await app.file("Work/a.md")).toBe("# a\n\nInside work.");
  await app.screenshot("bare-page-saved");
});
