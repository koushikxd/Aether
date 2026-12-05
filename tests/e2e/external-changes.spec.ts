import { expect, SETTINGS, test, type AetherApp } from "./app";

const PAGE = "# Page\n\nBody\n";
const FROM_CLI = "# Page\n\nBody\n\nAdded by the CLI\n";

async function openPage(app: AetherApp) {
  await app.seed({ "Page.md": PAGE });
  await app.row("Page").click();
  await expect(app.editor.locator("h1")).toHaveText("Page");
}

function conflictDialog(app: AetherApp) {
  return app.page.getByRole("alertdialog", {
    name: "This page changed elsewhere",
  });
}

async function typeThenWriteExternally(app: AetherApp) {
  await app.typeAtEnd("Body", " mine");
  await app.writeExternally("Page.md", FROM_CLI);
  await expect(conflictDialog(app)).toBeVisible();
}

test("an external change to the open page with no pending edits reloads it in place", async ({
  app,
}) => {
  await app.page.clock.install();
  await openPage(app);
  await app.caretAtEnd("Body");

  await app.writeExternally("Page.md", FROM_CLI);

  await expect(app.editor).toContainText("Added by the CLI");
  await expect(conflictDialog(app)).toHaveCount(0);
  expect((await app.editorSelection()).block).toBe("Body");
  await app.page.clock.runFor(1000);
  expect(await app.file("Page.md")).toBe(FROM_CLI);
  await app.screenshot("external-change-reloaded");
});

test("an external change right after the app saves the open page still reloads it", async ({
  app,
}) => {
  await app.page.clock.install();
  await openPage(app);
  await app.typeAtEnd("Body", " mine");
  await app.page.clock.runFor(1000);
  await expect.poll(() => app.file("Page.md")).toBe("# Page\n\nBody mine");

  await app.writeExternally("Page.md", FROM_CLI);

  await expect(app.editor).toContainText("Added by the CLI");
  await expect(conflictDialog(app)).toHaveCount(0);
  await app.screenshot("external-change-after-own-save");

  await app.writeExternally("Page.md", "# Page\n\nBody mine");
  await expect(app.editor).not.toContainText("Added by the CLI");
});

test("with pending edits, a dialog asks which version to keep and autosave does not overwrite the external change", async ({
  app,
}) => {
  await app.page.clock.install();
  await openPage(app);
  await typeThenWriteExternally(app);
  await app.screenshot("external-change-pending-edits");

  await app.page.clock.runFor(1000);
  expect(await app.file("Page.md")).toBe(FROM_CLI);

  await conflictDialog(app)
    .getByRole("button", { name: "Load the new version" })
    .click();
  await expect(conflictDialog(app)).toHaveCount(0);
  await expect(app.editor).toContainText("Added by the CLI");
  await expect(app.editor).not.toContainText("mine");
  await app.page.clock.runFor(1000);
  expect(await app.file("Page.md")).toBe(FROM_CLI);
});

test("with pending edits, Keep my edits saves the editor over the external change", async ({
  app,
}) => {
  await app.page.clock.install();
  await openPage(app);
  await typeThenWriteExternally(app);

  await conflictDialog(app)
    .getByRole("button", { name: "Keep my edits" })
    .click();

  await expect.poll(() => app.file("Page.md")).toBe("# Page\n\nBody mine");
  await expect(conflictDialog(app)).toHaveCount(0);
  await expect(app.editor).not.toContainText("Added by the CLI");
});

test("typing on while the dialog opens neither picks a version nor edits the page", async ({
  app,
}) => {
  await app.page.clock.install();
  await openPage(app);
  await typeThenWriteExternally(app);

  await app.page.keyboard.type(" more ");
  await app.page.keyboard.press("Enter");
  await app.page.clock.runFor(1000);

  await expect(conflictDialog(app)).toBeVisible();
  await expect(app.editor).not.toContainText("more");
  expect(await app.file("Page.md")).toBe(FROM_CLI);
  await app.screenshot("external-change-dialog");
});

test("in source mode, an external change with no pending edits reloads the source text", async ({
  app,
}) => {
  await openPage(app);
  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  const source = app.page.locator("textarea");
  await expect(source).toHaveValue(/Body/);

  await app.writeExternally("Page.md", FROM_CLI);

  await expect(source).toHaveValue(/Added by the CLI/);
  await expect(conflictDialog(app)).toHaveCount(0);
});

test("in source mode, Load the new version right after typing drops the draft instead of saving it later", async ({
  app,
}) => {
  await app.page.clock.install();
  await openPage(app);
  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  const source = app.page.locator("textarea");
  await expect(source).toHaveValue(/Body/);

  await app.page.clock.pauseAt(
    await app.page.evaluate(() => Date.now() + 1000),
  );
  await source.press("End");
  await source.pressSequentially(" mine");
  await app.writeExternally("Page.md", FROM_CLI);
  await conflictDialog(app)
    .getByRole("button", { name: "Load the new version" })
    .click();
  await expect(source).toHaveValue(/Added by the CLI/);

  await app.page.clock.runFor(1000);
  expect(await app.file("Page.md")).toBe(FROM_CLI);
  await app.screenshot("external-change-source-refresh");
});

test("a reload that answers after another page is opened does not replace that page", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({ "Page.md": PAGE, "Other.md": "# Other\n\nOther body\n" });
  await app.row("Page").click();
  await expect(app.editor.locator("h1")).toHaveText("Page");

  await app.hold("read_page");
  const reads = (await app.calls("read_page")).length;
  await app.writeExternally("Page.md", FROM_CLI);
  await expect
    .poll(async () => (await app.calls("read_page")).length)
    .toBeGreaterThan(reads);
  await app.row("Other").click();
  await app.releaseLatest("read_page");
  await expect(app.editor.locator("h1")).toHaveText("Other");

  await app.release("read_page");
  await app.page.clock.runFor(1000);
  await expect(app.editor.locator("h1")).toHaveText("Other");
  await expect(app.editor).not.toContainText("Added by the CLI");
  expect(await app.file("Other.md")).toBe("# Other\n\nOther body\n");
  await app.screenshot("stale-reload-dropped");

  await app.row("Page").click();
  await expect(app.editor).toContainText("Added by the CLI");
});

test("pins the CLI writes to the settings file show in the sidebar", async ({
  app,
}) => {
  await app.seed({
    "A.md": "# A\n",
    "B.md": "# B\n",
    [SETTINGS]: JSON.stringify({ pinnedPageIds: ["A"] }),
  });
  const pinned = app.sidebar.getByRole("region", { name: "Pinned" });
  await expect(
    pinned.getByRole("button", { name: "A", exact: true }),
  ).toBeVisible();

  await app.writeExternally(SETTINGS, JSON.stringify({ pinnedPageIds: ["B"] }));

  await expect(
    pinned.getByRole("button", { name: "B", exact: true }),
  ).toBeVisible();
  await expect(
    pinned.getByRole("button", { name: "A", exact: true }),
  ).toHaveCount(0);
});
