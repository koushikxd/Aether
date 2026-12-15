import { expect, test, type AetherApp } from "./app";

const SETTINGS = ".aether/settings.json";

async function deleteFromMenu(app: AetherApp, name: string) {
  await app.rowMenu(name, "Delete");
  const dialog = app.page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden();
  await expect(app.row(name)).toHaveCount(0);
}

const undo = (app: AetherApp) => app.page.keyboard.press("ControlOrMeta+z");

function tabs(app: AetherApp) {
  return app.page.getByRole("tablist", { name: "Open pages" }).getByRole("tab");
}

test("Cmd+Z brings a deleted page back with its sub-pages, its pin and its tab", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({ pinnedPageIds: ["Page/A", "Keep"] }),
    "Page.md": "# Page\n",
    "Page/A.md": "# A\n\nInside A\n",
    "Page/B/C.md": "# C\n",
    "Page/spec.pdf": "pdf",
    "Keep.md": "# Keep\n\nKept body\n",
  });
  await app.openRow("Keep");
  await app.expand("Page");
  await app.row("A").click({ modifiers: ["ControlOrMeta"] });
  await expect(app.editor).toContainText("Inside A");
  const before = await app.files();

  await deleteFromMenu(app, "Page");
  await expect(tabs(app)).toHaveText(["Keep"]);
  await expect(app.editor).toContainText("Kept body");
  await undo(app);

  await expect(app.row("Page")).toBeVisible();
  await expect(app.editor).toContainText("Inside A");
  await expect(tabs(app)).toHaveText(["Keep", "A"]);
  expect(await app.fileList()).toEqual([
    "Keep.md",
    "Page.md",
    "Page/A.md",
    "Page/B/C.md",
    "Page/spec.pdf",
  ]);
  expect((await app.files())["Page/A.md"]).toBe(before["Page/A.md"]);
  expect((await app.settings()).pinnedPageIds).toEqual(["Page/A", "Keep"]);
});

test("Cmd+Z in the editor undoes typing and deleted pages in the order they happened", async ({
  app,
}) => {
  await app.seed({
    "Home.md": "# Home\n\nBody\n",
    "Other.md": "# Other\n",
  });
  await app.openRow("Home");
  await app.page.clock.setFixedTime(Date.now());
  await app.typeAtEnd("Body", " before");
  await deleteFromMenu(app, "Other");
  await app.typeAtEnd("Body before", " after");
  await expect(app.editor).toContainText("Body before after");

  await undo(app);
  await expect(app.editor).not.toContainText("after");
  await expect(app.row("Other")).toHaveCount(0);

  await undo(app);
  await expect(app.row("Other")).toBeVisible();
  await expect(app.editor).toContainText("Body before");

  await undo(app);
  await expect(app.editor).not.toContainText("before");
});

test("pages deleted together come back with one Cmd+Z, and earlier deletes with the next", async ({
  app,
}) => {
  await app.seed({
    "One.md": "# One\n",
    "Two.md": "# Two\n",
    "Three.md": "# Three\n",
    "Four.md": "# Four\n",
  });
  await deleteFromMenu(app, "One");
  await app.rowMenu("Two", "Select multiple");
  await app.row("Three").click();
  const bar = app.sidebar.locator("[data-selection-bar]");
  await bar.getByRole("button", { name: "Delete" }).click();
  const dialog = app.page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => app.fileList()).toEqual(["Four.md"]);

  await undo(app);
  await expect
    .poll(() => app.fileList())
    .toEqual(["Four.md", "Three.md", "Two.md"]);

  await undo(app);
  await expect
    .poll(() => app.fileList())
    .toEqual(["Four.md", "One.md", "Three.md", "Two.md"]);
});
