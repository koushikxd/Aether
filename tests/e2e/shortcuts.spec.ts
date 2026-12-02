import { expect, test, type AetherApp } from "./app";

const PAGES = {
  "Alpha.md": "# Alpha\n\nFirst line.\n",
  "Beta.md": "# Beta\n\nThe quarterly Budget review.\n",
};

function searchInput(app: AetherApp) {
  return app.menu.getByPlaceholder("Search page contents...");
}

function linkEditor(app: AetherApp) {
  return app.page.getByRole("textbox", { name: "Link URL" });
}

/** Opens Alpha and puts the cursor in its body. */
async function focusEditor(app: AetherApp) {
  await app.open("Alpha");
  await app.editor.getByText("First line.", { exact: true }).click();
  await expect(app.editor).toBeFocused();
}

test("Cmd+Shift+F opens Search Pages, and Enter on a body match opens the page", async ({
  app,
}) => {
  await app.seed(PAGES);

  await app.page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(searchInput(app)).toBeFocused();

  // From the menu's root, Cmd+Shift+F also lands in Search Pages
  await app.page.keyboard.press("Escape");
  await expect(app.menu.getByPlaceholder(/type a command/)).toBeVisible();
  await app.page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(searchInput(app)).toBeFocused();

  await app.page.keyboard.type("budget");
  const rows = app.menu.getByRole("button");
  await expect(rows.filter({ hasText: "Alpha" })).toBeHidden();
  await expect(rows.filter({ hasText: "Beta" })).toContainText("Budget");
  await app.screenshot("search-pages");

  await app.page.keyboard.press("Enter");
  await expect(app.menu).toBeHidden();
  await expect(app.editor).toContainText("The quarterly Budget review.");
});

test("Cmd+Shift+L in the editor opens the link editor", async ({ app }) => {
  await app.seed(PAGES);
  await focusEditor(app);

  await app.page.keyboard.press("ControlOrMeta+Shift+l");
  await expect(linkEditor(app)).toBeVisible();
  await expect(app.menu).toBeHidden();
  await app.screenshot("link-editor");
});

test("Cmd+K in the editor opens the command menu, not the link editor", async ({
  app,
}) => {
  await app.seed(PAGES);
  await focusEditor(app);

  await app.page.keyboard.press("ControlOrMeta+k");
  await expect(app.menu.getByRole("textbox")).toBeFocused();
  await expect(linkEditor(app)).toHaveCount(0);
  await app.screenshot("command-menu-from-editor");
});

test("Cmd+/ opens the shortcuts list; Escape or a click outside closes it and focus goes back", async ({
  app,
}) => {
  await app.seed(PAGES);
  await focusEditor(app);
  const list = app.page.getByRole("alertdialog", { name: "Shortcuts" });

  await app.page.keyboard.press("ControlOrMeta+/");
  await expect(list).toBeVisible();
  await expect(list).toContainText("Find and replace");
  await expect(list).toContainText("Duplicate block");
  await app.screenshot("shortcuts-list");
  await app.page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(app.editor).toBeFocused();

  await app.page.keyboard.press("ControlOrMeta+/");
  await expect(list).toBeVisible();
  await app.page.mouse.click(5, 300);
  await expect(list).toBeHidden();
});

test("Cmd+Alt+F (Ctrl+H elsewhere) opens find with replace", async ({
  app,
}) => {
  await app.seed(PAGES);
  await focusEditor(app);
  const mac = await app.page.evaluate(() => /Mac/.test(navigator.userAgent));
  await app.page.keyboard.press(mac ? "Meta+Alt+f" : "Control+h");
  await expect(app.page.getByPlaceholder("Replace with...")).toBeVisible();
  await app.screenshot("find-replace");
});

test("an icon button is named without its shortcut, which its tooltip shows", async ({
  app,
}) => {
  await app.seed(PAGES);

  const newPage = app.page.getByRole("button", {
    name: "New page",
    exact: true,
  });
  await expect(newPage).toBeVisible();
  await newPage.hover();
  await expect(app.page.getByRole("tooltip")).toHaveText(/^New page \(.+N\)$/);
  await app.screenshot("icon-button-shortcut-tooltip");
});
