import { expect, test, type AetherApp } from "./app";

const UPDATE = {
  rid: 1,
  currentVersion: "1.0.1",
  version: "9.9.9",
  body: "Fixes",
  rawJson: {},
};

/** The update toast the app shows 3 s after it starts. */
function updateToast(app: AetherApp) {
  return app.page.locator("[data-sonner-toast]").filter({ hasText: "9.9.9" });
}

async function downloadFromToast(app: AetherApp) {
  await updateToast(app)
    .getByRole("button", { name: "Download" })
    .click({ timeout: 10_000 });
}

async function restarts(app: AetherApp) {
  return (await app.calls("plugin:process|restart")).length;
}

async function updaterCalls(app: AetherApp) {
  return (await app.calls())
    .map((call) => call.cmd)
    .filter((cmd) => /^plugin:(updater|process)\|/.test(cmd));
}

test("Download fetches the update, and Restart now in the toast installs it and restarts Aether", async ({
  app,
}) => {
  await app.answer({ "plugin:updater|check": UPDATE });
  await app.seed({ "Home.md": "# Home\n" });

  await downloadFromToast(app);
  const restart = updateToast(app).getByRole("button", { name: "Restart now" });
  await expect(restart).toBeVisible();
  await expect(updateToast(app)).toContainText("Aether 9.9.9 is ready");
  // Downloaded, but nothing installs or restarts until the user asks
  expect(await updaterCalls(app)).toEqual(["plugin:updater|download"]);
  await app.screenshot("update-ready-toast");

  await restart.click();
  await expect.poll(() => restarts(app)).toBe(1);
  expect(await updaterCalls(app)).toEqual([
    "plugin:updater|download",
    "plugin:updater|install",
    "plugin:process|restart",
  ]);
});

test("an update downloaded from the toast restarts from Settings after the toast is closed", async ({
  app,
}) => {
  await app.answer({ "plugin:updater|check": UPDATE });
  await app.seed({ "Home.md": "# Home\n" });

  await downloadFromToast(app);
  await expect(
    updateToast(app).getByRole("button", { name: "Restart now" }),
  ).toBeVisible();
  await updateToast(app).getByRole("button", { name: "Close toast" }).click();
  await expect(updateToast(app)).toHaveCount(0);

  await app.openSettings();
  const settings = app.page.locator("[data-settings-content]");
  await app.page.getByRole("button", { name: /^About/ }).click();
  await expect(settings).toContainText(
    "Aether 9.9.9 is downloaded. Restart to finish updating.",
  );
  await app.screenshot("update-ready-in-settings");
  expect(await app.calls("plugin:updater|install")).toHaveLength(0);

  await settings.getByRole("button", { name: "Restart now" }).click();
  await expect.poll(() => restarts(app)).toBe(1);
  expect(await updaterCalls(app)).toEqual([
    "plugin:updater|download",
    "plugin:updater|install",
    "plugin:process|restart",
  ]);
});

test("Restart now while a page asks which version to keep installs and restarts only after the choice", async ({
  app,
}) => {
  await app.answer({ "plugin:updater|check": UPDATE });
  await app.seed({ "Page.md": "# Page\n\nBody\n" });
  await app.openRow("Page");
  await downloadFromToast(app);
  const restart = updateToast(app).getByRole("button", { name: "Restart now" });
  await expect(restart).toBeVisible();

  await app.typeAtEnd("Body", " mine");
  await app.writeExternally("Page.md", "# Page\n\nBody\n\nFrom the CLI\n");
  const conflict = app.page.getByRole("alertdialog", {
    name: "This page changed elsewhere",
  });
  await expect(conflict).toBeVisible();
  await restart.click();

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
