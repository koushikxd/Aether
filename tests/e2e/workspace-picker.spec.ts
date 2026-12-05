import { expect, test } from "./app";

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

test("a folder opened from the command line first saves the edit being typed, then switches", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({ "Page.md": "# Page\n\nBody\n" });
  await app.open("Page");
  await app.typeAtEnd("Body", " edited");
  await app.emit("set-workspace", "/Users/me/Other");
  await expect
    .poll(async () =>
      (await app.calls())
        .map((call) => call.cmd)
        .filter((cmd) => cmd === "save_page" || cmd === "set_workspace"),
    )
    .toEqual(["save_page", "set_workspace"]);
  expect(await app.savedMarkdown("Page")).toBe("# Page\n\nBody edited");
  expect(await app.calls("set_workspace")).toEqual([
    expect.objectContaining({ args: { path: "/Users/me/Other" } }),
  ]);
});
