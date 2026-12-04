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
