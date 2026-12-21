import { expect, test, type AetherApp } from "./app";

const UPDATE = {
  rid: 1,
  currentVersion: "1.0.1",
  version: "9.9.9",
  body: "Fixes",
  rawJson: {},
};

function updateToast(app: AetherApp) {
  return app.page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Aether 9.9.9 is available" });
}

async function restarts(app: AetherApp) {
  return (await app.calls("plugin:process|restart")).length;
}

test("Update now installs the update and restarts Aether", async ({ app }) => {
  await app.page.clock.install();
  await app.answer({ "plugin:updater|check": UPDATE });
  await app.seed({ "Home.md": "# Home\n" });
  await app.page.clock.runFor(3000);

  await updateToast(app).getByRole("button", { name: "Update now" }).click();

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

test("a release published while Aether is open shows the update toast within the hour", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({ "Home.md": "# Home\n" });
  await app.page.clock.runFor(3000);
  await app.publishUpdate(UPDATE);

  await app.page.clock.runFor(60 * 60_000);

  await expect(updateToast(app)).toBeVisible();
});

test("coming back to Aether shows a release published while it was in the background", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({ "Home.md": "# Home\n" });
  await app.page.clock.runFor(3000);
  await app.publishUpdate(UPDATE);

  await app.page.evaluate(() => window.dispatchEvent(new Event("focus")));

  await expect(updateToast(app)).toBeVisible();
});

test("a closed update toast stays closed when Aether checks again", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({ "Home.md": "# Home\n" });
  await app.publishUpdate(UPDATE);
  await app.page.clock.runFor(3000);
  await updateToast(app).getByRole("button", { name: "Close toast" }).click();
  await expect(updateToast(app)).toHaveCount(0);

  await app.page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await app.page.clock.runFor(60 * 60_000);

  await expect(updateToast(app)).toHaveCount(0);
});

test("an update downloaded while a page asks which version to keep installs and restarts only after the choice", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.answer({ "plugin:updater|check": UPDATE });
  await app.seed({ "Page.md": "# Page\n\nBody\n" });
  await app.openRow("Page");
  await app.hold("plugin:updater|download");
  await app.page.clock.runFor(3000);
  await updateToast(app).getByRole("button", { name: "Update now" }).click();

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
  expect(await app.calls("plugin:updater|install")).toHaveLength(0);
  expect(await restarts(app)).toBe(0);

  await conflict.getByRole("button", { name: "Keep my edits" }).click();
  await expect.poll(() => restarts(app)).toBe(1);
  expect(await app.file("Page.md")).toBe("# Page\n\nBody mine");
});
