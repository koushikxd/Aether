import { expect, test } from "./app";

/** The options of a native folder picker, as the dialog plugin gets them. */
const folderPicker = (options: Record<string, unknown> = {}) => ({
  args: {
    options: expect.objectContaining({ directory: true, ...options }),
  },
});

test("Choose your workspace folder on the welcome screen opens the picked folder", async ({
  app,
}) => {
  await app.bootWithoutWorkspace({ "Picked.md": "# Picked\n" });
  await app.pickFile("/Users/me/Notes");
  await app.page
    .getByRole("button", { name: "Choose your workspace folder" })
    .click();
  await expect
    .poll(() => app.calls("plugin:dialog|open"))
    .toEqual([expect.objectContaining(folderPicker())]);
  await expect(app.row("Picked")).toBeVisible();
  expect(await app.calls("set_workspace")).toEqual([
    expect.objectContaining({ args: { path: "/Users/me/Notes" } }),
  ]);
  await app.screenshot("welcome-picked-workspace");
});

test("Change workspace in Settings starts the picker in the current workspace", async ({
  app,
}) => {
  await app.seed({ "Page.md": "# Page\n" });
  await app.openSettings();
  await app.page.getByRole("button", { name: "Change workspace" }).click();
  await expect
    .poll(() => app.calls("plugin:dialog|open"))
    .toEqual([
      expect.objectContaining(folderPicker({ defaultPath: "/fake/workspace" })),
    ]);
  await app.screenshot("settings-change-workspace");
});
