import { expect, test } from "./app";

test("closing the command menu puts the cursor back in the page", async ({
  app,
}) => {
  await app.seed({ "Note.md": "# Note\n\nBody\n" });
  await app.open("Note");
  await expect(app.editor).toContainText("Body");

  await app.page.keyboard.press("ControlOrMeta+k");
  await expect(app.menu).toBeVisible();
  await app.page.keyboard.press("Escape");
  await expect(app.menu).toBeHidden();

  await expect(app.editor).toBeFocused();
  await app.screenshot("editor-focused-after-menu");
});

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
