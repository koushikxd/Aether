import { expect, SETTINGS, test } from "./app";

test("ignoring a folder in settings hides its pages, and resetting shows them", async ({
  app,
}) => {
  await app.seed({
    "Home.md": "# Home\n",
    "Archive/Old.md": "# Old\n",
  });
  await expect(app.row("Archive")).toBeVisible();

  const back = app.page.getByRole("button", { name: /^Back/ });

  await app.openSettings();
  await app.page
    .getByPlaceholder("node_modules", { exact: true })
    .fill("Archive");
  await app.page.getByRole("button", { name: "Add", exact: true }).click();
  await expect
    .poll(() => app.settings())
    .toMatchObject({ ignoredPatterns: expect.arrayContaining(["Archive"]) });
  await back.click();

  await expect(app.row("Home")).toBeVisible();
  await expect(app.row("Archive")).toHaveCount(0);
  await app.screenshot("settings-ignored-folder");

  await app.openSettings();
  await app.page.getByRole("button", { name: "Reset to defaults" }).click();
  await back.click();
  await expect(app.row("Archive")).toBeVisible();
});

test("a settings file another program writes reaches the editor's zoom", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  const zoom = () =>
    app.page.evaluate(() => document.documentElement.style.zoom);

  await app.page.keyboard.press("ControlOrMeta+Equal");
  await expect.poll(zoom).toBe("1.05");

  await app.writeExternally(SETTINGS, JSON.stringify({ interfaceZoom: 1.2 }));
  await expect.poll(zoom).toBe("1.2");
  await app.screenshot("settings-external-zoom");
});

test("a settings file with a mistyped field shows the defaults and is not written over", async ({
  app,
}) => {
  const text = JSON.stringify({ interfaceZoom: "big", pinnedPageIds: ["A"] });
  await app.seed({ "A.md": "# A\n", "B.md": "# B\n", [SETTINGS]: text });
  const pinned = app.sidebar.getByRole("region", { name: "Pinned" });
  await expect(app.row("B")).toBeVisible();
  await expect(pinned).toHaveCount(0);

  await app.rowMenu("B", "Pin");

  await expect(
    app.page.getByText(/^Aether cannot read \.aether\/settings\.json/),
  ).toBeVisible();
  expect(await app.file(SETTINGS)).toBe(text);
  await app.screenshot("settings-unreadable");
});
