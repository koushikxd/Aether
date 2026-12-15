import { expect, SETTINGS, test, type AetherApp } from "./app";

const PARENT = "# Home\n\nIntro\n\n[Plans](Home/Plans.md)\n\nOutro\n";

const seed = {
  "Home.md": PARENT,
  "Home/Plans.md": "# Plans\n\nPlan body\n",
  "Home/Plans/Deep.md": "# Deep\n",
  "Other.md": "# Other\n",
};

const SEEDED = Object.keys(seed);

const prompt = (app: AetherApp) =>
  app.page.getByRole("region", { name: 'Delete "Plans"?' });

const settings = (app: AetherApp) =>
  app.page.getByRole("dialog", { name: "Settings" });

function tabs(app: AetherApp) {
  return app.page.getByRole("tablist", { name: "Open pages" }).getByRole("tab");
}

async function removeLine(app: AetherApp) {
  await app.editor.locator("[data-page-link-block]").hover();
  await app.page.getByRole("button", { name: "Block actions" }).click();
  await app.page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(app.editor).not.toContainText("Plans");
}

async function deleteFromMenu(app: AetherApp, name: string) {
  await app.rowMenu(name, "Delete");
  const dialog = app.page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden();
}

async function openArchive(app: AetherApp) {
  await app.openSettings();
  await settings(app)
    .getByRole("button", { name: /^Archive/ })
    .click();
}

test("removing a sub-page's line offers to delete the page, and one Cmd+Z brings back both", async ({
  app,
}) => {
  await app.seed(seed);
  await app.openRow("Home");
  await app.expand("Home");
  await app.row("Plans").click({ modifiers: ["ControlOrMeta"] });
  await tabs(app).filter({ hasText: "Home" }).click();
  await expect(app.editor).toContainText("Outro");

  await removeLine(app);
  await expect(prompt(app)).toContainText("This also deletes 1 sub-page.");
  await prompt(app).getByRole("button", { name: "Delete page" }).click();

  await expect(prompt(app)).toHaveCount(0);
  await expect(app.row("Plans")).toHaveCount(0);
  await expect(tabs(app)).toHaveText(["Home"]);
  expect(await app.fileList()).toEqual(["Home.md", "Other.md"]);

  await app.page.keyboard.press("ControlOrMeta+z");
  await expect(app.editor).toContainText("Plans");
  await expect.poll(() => app.fileList()).toEqual(SEEDED);
  await expect
    .poll(() => app.file("Home.md"))
    .toContain("[Plans](Home/Plans.md)");
});

test("keeping the page leaves it in the sidebar without its line", async ({
  app,
}) => {
  await app.seed(seed);
  await app.openRow("Home");
  await app.expand("Home");
  await removeLine(app);
  await prompt(app).getByRole("button", { name: "Keep page" }).click();

  await expect(prompt(app)).toHaveCount(0);
  await expect(app.row("Plans")).toBeVisible();
  await expect.poll(() => app.file("Home.md")).not.toContain("Plans");
});

test("the question goes away with Escape or by typing on, and Tab reaches its buttons", async ({
  app,
}) => {
  await app.seed(seed);
  await app.openRow("Home");
  await removeLine(app);
  await app.page.keyboard.press("Escape");
  await expect(prompt(app)).toHaveCount(0);

  await app.page.keyboard.press("ControlOrMeta+z");
  await expect(app.editor).toContainText("Plans");
  await removeLine(app);
  await expect(prompt(app)).toBeVisible();
  await app.page.keyboard.type("x");
  await expect(prompt(app)).toHaveCount(0);

  await expect(async () => {
    await app.page.keyboard.press("ControlOrMeta+z");
    await expect(app.editor).toContainText("Plans", { timeout: 300 });
  }).toPass();
  await removeLine(app);
  await expect(
    prompt(app).getByRole("button", { name: "Delete page" }),
  ).toBeEnabled();
  await app.page.keyboard.press("Tab");
  await expect(
    prompt(app).getByRole("button", { name: "Keep page" }),
  ).toBeFocused();
  await app.page.keyboard.press("Tab");
  await app.page.keyboard.press("Enter");
  await expect.poll(() => app.fileList()).toEqual(["Home.md", "Other.md"]);
});

test("nothing is asked when the page is only moved, cut, or still linked, or lives elsewhere", async ({
  app,
}) => {
  await app.seed({
    ...seed,
    "Home.md":
      "# Home\n\n[Plans](Home/Plans.md)\n\nAlso [Plans](Home/Plans.md) here\n\n[Other](Other.md)\n\nEnd\n",
  });
  await app.openRow("Home");
  const questions = app.page.getByRole("region", { name: /^Delete / });
  const lines = app.editor.locator("[data-page-link-block]");

  const deleteLine = async (text: string) => {
    await lines.filter({ hasText: text }).hover();
    await app.page.getByRole("button", { name: "Block actions" }).click();
    await app.page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(lines.filter({ hasText: text })).toHaveCount(0);
    await app.page.waitForTimeout(200);
    await expect(questions).toHaveCount(0);
  };
  await deleteLine("Plans");
  await deleteLine("Other");
  await app.page.keyboard.press("ControlOrMeta+z");
  await app.page.keyboard.press("ControlOrMeta+z");
  await expect(lines).toHaveCount(2);

  await app.select("Plans");
  await app.page.keyboard.press("ControlOrMeta+x");
  await expect(lines).toHaveCount(1);
  await app.page.waitForTimeout(200);
  await expect(questions).toHaveCount(0);
  expect(await app.file("Home/Plans.md")).toBeDefined();
});

test("a deleted page waits in Settings, Archive, and comes back whole", async ({
  app,
}) => {
  await app.seed(seed);
  await app.expand("Home");
  await deleteFromMenu(app, "Plans");
  await deleteFromMenu(app, "Other");
  await openArchive(app);

  const row = settings(app).getByRole("listitem").filter({ hasText: "Plans" });
  await expect(row).toContainText("Home");
  await expect(row).toContainText("1 sub-page");
  await expect(row).toContainText("Deletes in 7 days");
  await row.getByRole("button", { name: "Restore" }).click();

  await expect(row).toHaveCount(0);
  await expect(settings(app).getByRole("listitem")).toHaveCount(1);
  await expect
    .poll(() => app.fileList())
    .toEqual(["Home.md", "Home/Plans.md", "Home/Plans/Deep.md"]);

  await app.closeSettings();
  await app.page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => app.fileList()).toEqual(SEEDED);
});

test("archived pages can be deleted forever, one or all, after a confirmation", async ({
  app,
}) => {
  await app.seed({
    "One.md": "# One\n",
    "Two.md": "# Two\n",
    "Six.md": "# Six\n",
  });
  for (const name of ["One", "Two", "Six"]) await deleteFromMenu(app, name);
  await openArchive(app);
  const rows = settings(app).getByRole("listitem");
  const confirm = app.page.getByRole("alertdialog");

  const one = rows.filter({ hasText: "One" });
  await one.getByRole("button", { name: "Delete forever" }).click();
  await expect(confirm).toContainText("cannot be undone");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(rows).toHaveCount(3);
  await one.getByRole("button", { name: "Delete forever" }).click();
  await confirm.getByRole("button", { name: "Delete forever" }).click();
  await expect(rows).toHaveCount(2);

  await settings(app).getByRole("button", { name: "Empty archive" }).click();
  await confirm.getByRole("button", { name: "Delete forever" }).click();
  await expect(rows).toHaveCount(0);
  await expect(settings(app)).toContainText("The archive is empty.");
});

test("the archive is cleaned when Aether opens, after 7 days or the time picked in Archive", async ({
  app,
}) => {
  await app.seed({ "One.md": "# One\n", "Two.md": "# Two\n" });
  await expect
    .poll(async () => (await app.calls("clean_archive")).map((c) => c.args))
    .toEqual([{ days: 7 }]);

  await deleteFromMenu(app, "One");
  await openArchive(app);
  await settings(app).getByLabel("Keep deleted pages for").selectOption("30");
  await expect(settings(app).getByRole("listitem")).toContainText(
    "Deletes in 30 days",
  );
  expect((await app.settings()).archiveDays).toBe(30);
  expect(await app.calls("clean_archive")).toHaveLength(1);

  await app.reload();
  await expect
    .poll(async () => (await app.calls("clean_archive")).map((c) => c.args))
    .toEqual([{ days: 30 }]);
  await app.rowMenu("Two", "Delete");
  await expect(app.page.getByRole("alertdialog")).toContainText(
    "Archive in Settings keeps it for 30 days.",
  );
});

test("a saved archive time Aether does not offer falls back to 7 days", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({ archiveDays: 0 }),
    "One.md": "# One\n",
  });
  await expect
    .poll(async () => (await app.calls("clean_archive")).map((c) => c.args))
    .toEqual([{ days: 7 }]);
});
