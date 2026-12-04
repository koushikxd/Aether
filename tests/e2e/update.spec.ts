import { expect, test, type AetherApp } from "./app";

const UPDATE = {
  rid: 1,
  currentVersion: "1.0.1",
  version: "9.9.9",
  body: "Fixes",
  rawJson: {},
};

/** Waits for the update toast the app shows 3 s after it starts. */
function updateToast(app: AetherApp) {
  return app.page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Aether 9.9.9 is available" });
}

async function restarts(app: AetherApp) {
  return (await app.calls("plugin:process|restart")).length;
}

test("Update now installs the update and restarts Aether", async ({ app }) => {
  await app.answer({ "plugin:updater|check": UPDATE });
  await app.seed({ "Home.md": "# Home\n" });

  await updateToast(app)
    .getByRole("button", { name: "Update now" })
    .click({ timeout: 10_000 });

  await expect.poll(() => restarts(app)).toBe(1);
  const order = (await app.calls())
    .map((call) => call.cmd)
    .filter((cmd) => /^plugin:(updater|process)\|/.test(cmd));
  expect(order).toEqual([
    "plugin:updater|download",
    "plugin:updater|install",
    "plugin:process|restart",
  ]);
  await expect(app.page.getByText("Restart Aether to use it")).toHaveCount(0);
});

test("an update downloaded while a page asks which version to keep installs and restarts only after the choice", async ({
  app,
}) => {
  await app.answer({ "plugin:updater|check": UPDATE });
  await app.seed({ "Page.md": "# Page\n\nBody\n" });
  await app.openRow("Page");
  await app.hold("plugin:updater|download");
  await updateToast(app)
    .getByRole("button", { name: "Update now" })
    .click({ timeout: 10_000 });

  // The file changes under unsaved edits while the update downloads
  await app.typeAtEnd("Body", " mine");
  await app.writeExternally("Page.md", "# Page\n\nBody\n\nFrom the CLI\n");
  const conflict = app.page.getByRole("alertdialog", {
    name: "This page changed elsewhere",
  });
  await expect(conflict).toBeVisible();
  await app.release("plugin:updater|download");

  await expect(
    app.page.getByText("Choose which version to keep, then Aether restarts."),
  ).toBeVisible();
  // Windows' installer quits Aether, so nothing installs before the choice either
  expect(await app.calls("plugin:updater|install")).toHaveLength(0);
  expect(await restarts(app)).toBe(0);
  await app.screenshot("update-waits-for-version-choice");

  await conflict.getByRole("button", { name: "Keep my edits" }).click();
  await expect.poll(() => restarts(app)).toBe(1);
  expect(await app.file("Page.md")).toBe("# Page\n\nBody mine");
});
