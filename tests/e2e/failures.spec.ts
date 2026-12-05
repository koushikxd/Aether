import { expect, test } from "./app";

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
  await app.page.keyboard.press("ControlOrMeta+n");

  await expect(
    app.page.getByText("The private pages file is damaged."),
  ).toBeVisible();
  await app.screenshot("vault-status-failed");
});

test("a page whose edits could not be saved is not moved, and keeps the edits", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({
    "Projects.md": "# Projects\n",
    "Trip.md": "# Trip\n\nDay one\n",
  });
  await app.open("Trip");
  await app.fail("save_page", "The disk is full.");
  await app.typeAtEnd("Day one", " and two");

  await app.openMenu();
  await app.menu.getByRole("textbox").fill("Move to");
  await app.page.keyboard.press("Enter");
  await app.page
    .locator("[data-move-picker]")
    .getByRole("textbox")
    .fill("proj");
  await app.page.keyboard.press("Enter");

  await expect(app.page.getByText(/The disk is full/).first()).toBeVisible();
  expect(await app.calls("move_page")).toEqual([]);
  await expect(app.editor).toContainText("Day one and two");
  await app.screenshot("move-refused-after-failed-save");
});

test("problems from opening the workspace are shown once it loads", async ({
  app,
}) => {
  const problems = [
    "Private pages stayed encrypted. The disk is full.",
    "Search will find nothing: its index could not be built (lock held). Open the workspace again to retry.",
  ];
  await app.answer({ take_workspace_problems: problems });
  await app.seed({ "Home.md": "# Home\n" });

  for (const problem of problems) {
    await expect(app.page.getByText(problem)).toBeVisible();
  }
  await app.screenshot("workspace-open-problems");
});
