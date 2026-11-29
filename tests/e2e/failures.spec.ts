import { expect, test } from "./app";

// A failure shows the backend's sentence, not a fixed "Failed to ..." text.

test("a failed image insert from the slash menu says why", async ({ app }) => {
  await app.seed({ "Note.md": "# Note\n\nBody\n" });
  await app.open("Note");
  await app.fail("copy_image_to_assets", "The disk is full.");
  await app.pickFile("/Users/me/Pictures/photo.jpg");

  await app.slash("Body", "image");

  await expect(app.page.getByText("The disk is full.")).toBeVisible();
  await expect(app.editor.locator("img")).toHaveCount(0);
  await app.screenshot("image-insert-failed");
});

test("a failed default name save says why", async ({ app }) => {
  await app.seed({ "Home.md": "# Home\n" });
  await app.openSettings();
  await app.fail("patch_settings", "The settings file is read-only.");

  const template = app.page.getByPlaceholder("Untitled");
  await template.fill("Note {date}");
  await template.blur();
  await expect(
    app.page.getByText("The settings file is read-only."),
  ).toBeVisible();
  await app.screenshot("default-name-save-failed");
});

test("a failed private pages status read says why", async ({ app }) => {
  await app.seed({ "Home.md": "# Home\n" });
  await app.fail("vault_status", "The private pages file is damaged.");
  // A new page lists the pages again, which reads the status again
  await app.page.keyboard.press("ControlOrMeta+n");

  await expect(
    app.page.getByText("The private pages file is damaged."),
  ).toBeVisible();
  await app.screenshot("vault-status-failed");
});
