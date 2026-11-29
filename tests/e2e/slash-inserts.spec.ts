import { expect, test, type AetherApp } from "./app";

// Image insert through the slash menu is covered in images.spec.ts.

async function openPage(app: AetherApp) {
  await app.seed({ "Note.md": "# Note\n\nBody\n" });
  await app.open("Note");
  await expect(app.editor).toContainText("Body");
}

test("the slash menu inserts a table", async ({ app }) => {
  await openPage(app);
  await app.slash("Body", "table");
  await expect(app.editor.locator("table tr")).toHaveCount(3);
  await app.page.keyboard.type("A");
  await app.page.keyboard.press("Tab");
  await app.page.keyboard.type("B");

  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toContain(
      "| A   | B   |     |\n| --- | --- | --- |\n|     |     |     |\n|     |     |     |",
    );
  await app.screenshot("slash-table");
});

test("the slash menu inserts block math", async ({ app }) => {
  await openPage(app);
  await app.slash("Body", "math");
  await app.page.getByPlaceholder("Enter KaTeX expression...").fill("x^2");
  await app.page.keyboard.press("ControlOrMeta+Enter");

  await expect(app.editor.locator(".katex")).toBeVisible();
  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toMatch(/^# Note\n\nBody\n\n\$\$\nx\^2\n\$\$\n*$/);
  await app.screenshot("slash-block-math");
});
