import { expect, test, type AetherApp } from "./app";
import type { FakeFiles } from "./fake-backend";

const PAGES: FakeFiles = {
  "Alpha.md": "# Alpha\n\nAlpha body.\n",
  "Beta.md": "# Beta\n\nBeta body.\n",
  "Gamma.md": "# Gamma\n\nGamma body.\n",
  "Delta.md": "# Delta\n\nDelta body.\n",
};

function pageRows(app: AetherApp) {
  return app.sidebar.locator("[data-page-tree]").getByRole("button");
}

function bar(app: AetherApp) {
  return app.sidebar.locator("[data-selection-bar]");
}

test("Select Multiple enters selection mode, clicks toggle, Done exits", async ({
  app,
}) => {
  await app.seed(PAGES);
  await app.row("Alpha").click();
  await expect(app.editor).toContainText("Alpha body.");

  await app.rowMenu("Beta", "Select multiple");
  await expect(bar(app)).toContainText("1 selected");
  await expect(app.row("Beta")).toHaveAttribute("aria-pressed", "true");

  await app.row("Gamma").click();
  await expect(bar(app)).toContainText("2 selected");
  await expect(app.row("Gamma")).toHaveAttribute("aria-pressed", "true");
  await expect(app.editor).toContainText("Alpha body.");

  await app.row("Beta").click();
  await expect(bar(app)).toContainText("1 selected");
  await expect(app.row("Beta")).toHaveAttribute("aria-pressed", "false");
  await app.screenshot("selection-mode");

  await bar(app).getByRole("button", { name: "Done" }).click();
  await expect(bar(app)).toBeHidden();
  await expect(app.row("Gamma")).not.toHaveAttribute("aria-pressed");

  await app.row("Gamma").click();
  await expect(app.editor).toContainText("Gamma body.");
  await expect(bar(app)).toBeHidden();
});

test("Esc exits selection mode", async ({ app }) => {
  await app.seed(PAGES);
  await app.rowMenu("Beta", "Select multiple");
  await app.row("Gamma").click();
  await expect(bar(app)).toContainText("2 selected");

  await app.page.keyboard.press("Escape");
  await expect(bar(app)).toBeHidden();
  await expect(app.row("Beta")).not.toHaveAttribute("aria-pressed");
});

test("Shift+click selects the range from the open page", async ({ app }) => {
  await app.seed(PAGES);
  const rows = pageRows(app);
  await expect(rows).toHaveCount(4);
  await rows.nth(0).click();
  const openBody = await app.editor.textContent();

  await rows.nth(2).click({ modifiers: ["Shift"] });
  await expect(bar(app)).toContainText("3 selected");
  for (const i of [0, 1, 2]) {
    await expect(rows.nth(i)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(rows.nth(3)).toHaveAttribute("aria-pressed", "false");
  expect(await app.editor.textContent()).toBe(openBody);
  await app.screenshot("shift-click-range");
});

test("Cmd+click opens the page and selects nothing", async ({ app }) => {
  await app.seed(PAGES);
  await app.row("Alpha").click();
  await app.row("Beta").click({ modifiers: ["ControlOrMeta"] });
  await expect(app.editor).toContainText("Beta body.");
  await expect(bar(app)).toBeHidden();
  await expect(app.row("Beta")).not.toHaveAttribute("aria-pressed");
});

test("bulk delete counts each sub-page once", async ({ app }) => {
  await app.seed({
    ...PAGES,
    "Page.md": "# Page\n",
    "Page/Child.md": "# Child\n",
    "Page/Child/Grand.md": "# Grand\n",
  });
  await app.expand("Page");
  await app.rowMenu("Page", "Select multiple");
  await app.row("Child").click();
  await app.row("Alpha").click();
  await expect(bar(app)).toContainText("3 selected");

  await bar(app).getByRole("button", { name: "Delete" }).click();
  const dialog = app.page.getByRole("alertdialog");
  // Alpha, Page, and Page's two sub-pages; Child is not counted twice
  await expect(dialog).toContainText("permanently delete 4 pages");
  await app.screenshot("bulk-delete-dialog");
  await dialog.getByRole("button", { name: "Delete" }).click();

  await expect(dialog).toBeHidden();
  await expect(bar(app)).toBeHidden();
  await expect
    .poll(() => app.fileList())
    .toEqual(["Beta.md", "Delta.md", "Gamma.md"]);
});

test("dragging a selection onto a page moves every selected page", async ({
  app,
}) => {
  await app.seed({
    ...PAGES,
    "Box.md": "# Box\n",
    "Box/Readme.md": "# Readme\n",
  });
  await app.rowMenu("Alpha", "Select multiple");
  await app.row("Beta").click();
  await expect(bar(app)).toContainText("2 selected");

  await app.drag("Alpha", "Box");

  await expect.poll(() => app.file("Box/Alpha.md")).toBeDefined();
  await expect.poll(() => app.file("Box/Beta.md")).toBeDefined();
  expect(await app.file("Gamma.md")).toBeDefined();
  await expect(bar(app)).toBeHidden();
  await app.screenshot("selection-dragged-into-box");
});
