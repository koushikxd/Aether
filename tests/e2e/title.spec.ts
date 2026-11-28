import { expect, test, type AetherApp } from "./app";

function title(app: AetherApp) {
  return app.editor.locator("> h1").first();
}

/** The empty title shows "Untitled", which also names it for screen readers. */
async function expectUntitled(app: AetherApp) {
  await expect(title(app)).toHaveText("");
  await expect(title(app)).toHaveAccessibleName("Untitled");
}

test("a new page starts with an empty title showing Untitled", async ({
  app,
}) => {
  await app.seed({ "Welcome.md": "# Welcome\n" });
  await app.page.keyboard.press("ControlOrMeta+n");
  await expect.poll(() => app.file("Untitled.md")).toBe("");

  await expectUntitled(app);
  await app.screenshot("new-page");

  // The cursor is in the title: typing names the page
  await app.page.keyboard.type("Groceries");
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("Milk");
  await expect
    .poll(() => app.file("Groceries.md"))
    .toBe("# Groceries\n\nMilk\n\n");
});

test("Backspace in the title keeps it a title", async ({ app }) => {
  await app.seed({ "Welcome.md": "# Welcome\n" });
  await app.page.keyboard.press("ControlOrMeta+n");
  await expect.poll(() => app.file("Untitled.md")).toBe("");
  await app.page.keyboard.type("ab");
  // The save and rename land before the arrows. Arrows within 200 ms of the
  // editor's focus can land at the document start, which ProseMirror reverts
  // as a focus artifact.
  await expect.poll(() => app.file("ab.md")).toBe("# ab\n\n");
  const caret = async () => (await app.editorSelection()).offset;
  // At the start of a named title, Backspace does nothing
  for (let i = 0; i < 2; i++) await app.page.keyboard.press("ArrowLeft");
  await expect.poll(caret).toBe(0);
  await app.page.keyboard.press("Backspace");
  await expect(app.editor.locator("> :first-child")).toHaveText("ab");
  await expect(title(app)).toHaveText("ab");

  for (let i = 0; i < 2; i++) await app.page.keyboard.press("ArrowRight");
  // A Backspace before the editor sees the caret move acts on the old caret
  await expect.poll(caret).toBe(2);
  for (let i = 0; i < 4; i++) await app.page.keyboard.press("Backspace");

  await expect(app.editor.locator("> :first-child")).toHaveRole("heading");
  await expectUntitled(app);
});

test("deleting everything leaves an empty title", async ({ app }) => {
  await app.seed({ "Note.md": "# Note\n\nBody.\n" });
  await app.row("Note").click();
  await app.editor.click();
  await app.page.keyboard.press("ControlOrMeta+a");
  await app.page.keyboard.press("Backspace");

  await expect(app.editor.locator("> :first-child")).toHaveRole("heading");
  await expectUntitled(app);
  await expect.poll(() => app.savedMarkdown("Note")).toBe("");
});

test("a page without a heading shows an empty title and saves without one", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({ "Plain.md": "Just a line.\n" });
  await app.open("Plain");
  await expectUntitled(app);
  await expect(app.editor.locator("> p")).toHaveText("Just a line.");
  // Past the autosave delay: opening the page writes nothing
  await app.page.clock.runFor(1000);
  expect(await app.file("Plain.md")).toBe("Just a line.\n");
  await app.screenshot("headingless-page");

  await app.editor.locator("> p").click();
  await app.page.keyboard.press("End");
  await app.page.keyboard.type(" More.");
  await expect
    .poll(() => app.savedMarkdown("Plain"))
    .toBe("Just a line. More.");
});
