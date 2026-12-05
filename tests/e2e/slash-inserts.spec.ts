import { expect, test, type AetherApp } from "./app";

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
  await app.page.getByRole("textbox", { name: "Formula" }).fill("x^2");
  await app.page.keyboard.press("ControlOrMeta+Enter");

  await expect(app.editor.locator(".katex")).toBeVisible();
  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toMatch(/^# Note\n\nBody\n\n\$\$\nx\^2\n\$\$\n*$/);
  await app.screenshot("slash-block-math");
});

test("[[ inserts the relative link Link to page writes on the phone", async ({
  app,
}) => {
  await app.seed({
    "Notes/Index.md": "# Index\n\nEnd\n",
    "Projects/Beta Plan.md": "# Beta Plan\n\nBeta body.\n",
  });
  await app.open("Notes/Index");
  await app.typeAtEnd("End", " [[beta");
  await expect(app.page.locator("[data-tippy-root]")).toContainText(
    "Beta Plan",
  );
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type(" now");

  await expect
    .poll(() => app.savedMarkdown("Notes/Index"))
    .toBe("# Index\n\nEnd [Beta Plan](../Projects/Beta%20Plan.md) now");
  await app.editor.getByRole("link", { name: "Beta Plan" }).click();
  await expect(app.editor).toContainText("Beta body.");
  await app.screenshot("wikilink-inserts-relative-link");
});
