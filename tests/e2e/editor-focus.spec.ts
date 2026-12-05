import { expect, test } from "./app";

test("the phone's editor toolbar is not on desktop", async ({ app }) => {
  await app.seed({ "Note.md": "# Note\n\nBody\n" });
  await app.open("Note");
  await app.caretAtEnd("Body");
  await expect(app.editor).toBeFocused();
  await expect(
    app.page.getByRole("toolbar", { name: "Editor toolbar" }),
  ).toHaveCount(0);
  await app.screenshot("no-phone-toolbar-on-desktop");
});

test("the link editor takes focus as it opens, without scrolling the page", async ({
  app,
}) => {
  const filler = Array.from({ length: 60 }, (_, i) => `Line ${i}`).join("\n\n");
  await app.page.clock.install();
  await app.seed({ "Note.md": `# Note\n\n${filler}\n\nLast line\n` });
  await app.open("Note");
  await app.caretAtEnd("Last line");
  const scroller = app.page.locator("[data-editor-scroll]");
  const scrolled = await scroller.evaluate((el) => el.scrollTop);
  expect(scrolled).toBeGreaterThan(0);

  const now = await app.page.evaluate(() => Date.now());
  await app.page.clock.pauseAt(now + 1000);
  await app.page.keyboard.press("ControlOrMeta+Shift+l");

  await expect(app.page.getByPlaceholder("Link text...")).toBeFocused();
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(scrolled);
  await app.screenshot("link-editor-focused");
});
