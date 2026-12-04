import { expect, test, type AetherApp } from "./app";

const PAGES = {
  "Alpha.md": "# Alpha\n\nFirst line.\n\nThe quarterly Budget review.\n",
  "Beta.md": "# Beta\n\nSecond body.\n",
};

function input(app: AetherApp) {
  return app.menu.getByRole("textbox");
}

function row(app: AetherApp, label: string) {
  return app.menu.getByRole("button").filter({ hasText: label });
}

function shortcutOf(app: AetherApp, label: string) {
  return row(app, label).locator("kbd");
}

/** Root filter, then Enter on the first row: opens the sub-view whose row is `label`. */
async function openSubView(app: AetherApp, label: string) {
  await input(app).fill(label);
  await app.page.keyboard.press("Enter");
  await expect(input(app)).toHaveValue("");
}

async function themeMode(app: AetherApp): Promise<unknown> {
  const { theme } = await app.settings();
  return typeof theme === "object" && theme && "mode" in theme
    ? theme.mode
    : undefined;
}

test("Cmd+K opens the menu from the main view and from Settings, Esc closes it", async ({
  app,
}) => {
  await app.seed(PAGES);
  // Root lists recently opened pages
  await app.open("Alpha");
  await expect(app.editor).toContainText("First line.");

  await app.openMenu();
  await expect(shortcutOf(app, "Search pages")).toHaveText(/F$/);
  await expect(row(app, "Theme")).toBeVisible();
  await expect(shortcutOf(app, "Settings")).toHaveText(/,$/);
  await expect(row(app, "Alpha")).toBeVisible();
  await app.screenshot("root");

  await app.page.keyboard.press("Escape");
  await expect(app.menu).toBeHidden();

  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(
    app.page.getByRole("heading", { name: "Workspace", exact: true }),
  ).toBeVisible();
  await app.openMenu();
  await app.page.keyboard.press("Escape");
  await expect(app.menu).toBeHidden();
});

test("Esc and Backspace in an empty input go back from a sub-view to root", async ({
  app,
}) => {
  await app.seed(PAGES);
  await app.openMenu();

  await openSubView(app, "Theme");
  await expect(app.menu.getByText("Theme", { exact: true })).toBeVisible();
  await expect(row(app, "Light")).toBeVisible();
  await expect(app.menu).toContainText("Back");
  await app.screenshot("theme-sub-view");

  await app.page.keyboard.press("Escape");
  await expect(app.menu).toBeVisible();
  await expect(row(app, "Search pages")).toBeVisible();
  await expect(row(app, "Light")).toBeHidden();

  await openSubView(app, "Theme");
  await app.page.keyboard.type("li");
  await app.page.keyboard.press("Backspace");
  await app.page.keyboard.press("Backspace");
  await expect(row(app, "Light")).toBeVisible();
  await app.page.keyboard.press("Backspace");
  await expect(row(app, "Search pages")).toBeVisible();
  await expect(row(app, "Light")).toBeHidden();
});

test("Cmd+1 runs the first visible row of a sub-view, before and after filtering", async ({
  app,
}) => {
  await app.page.emulateMedia({ colorScheme: "dark" });
  await app.seed(PAGES);

  // In Settings, where Cmd+1 also switches tabs: the menu must take the key
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await app.page.keyboard.press("ControlOrMeta+4");
  await expect(
    app.page.getByRole("heading", { name: "Workspace", exact: true }),
  ).toBeHidden();

  await app.openMenu();
  await openSubView(app, "Theme");
  await expect(row(app, "Light")).toContainText("1");
  await app.page.keyboard.press("ControlOrMeta+1");
  await expect(app.menu).toBeHidden();
  await expect.poll(() => themeMode(app)).toBe("light");
  // Settings stays open under the menu, on the tab Cmd+4 picked
  await expect(app.page.locator("[data-settings-content]")).toBeVisible();
  await expect(
    app.page.getByRole("heading", { name: "Workspace", exact: true }),
  ).toBeHidden();
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect.poll(() => app.isDark()).toBe(false);

  await app.openMenu();
  await openSubView(app, "Theme");
  await app.page.keyboard.type("dar");
  await expect(row(app, "Light")).toBeHidden();
  await expect(row(app, "Dark")).toContainText("1");
  await app.screenshot("theme-filtered");
  await app.page.keyboard.press("ControlOrMeta+1");
  await expect(app.menu).toBeHidden();
  await expect.poll(() => themeMode(app)).toBe("dark");
  await expect.poll(() => app.isDark()).toBe(true);
});

test("page commands show only while a page is open", async ({ app }) => {
  await app.seed(PAGES);
  const pageCommands = [
    "Copy and export",
    "Pin page",
    "Duplicate page",
    "Delete page",
  ];

  await app.openMenu();
  await expect(row(app, "New page")).toBeVisible();
  for (const label of pageCommands) {
    await expect(row(app, label)).toBeHidden();
  }
  await app.page.keyboard.press("Escape");

  await app.open("Alpha");
  await expect(app.editor).toContainText("First line.");
  await app.openMenu();
  for (const label of pageCommands) {
    await expect(row(app, label)).toBeVisible();
  }

  await openSubView(app, "Copy and export");
  for (const label of [
    "Copy Markdown",
    "Copy plain text",
    "Copy HTML",
    "Print as PDF",
    "Export Markdown",
  ]) {
    await expect(row(app, label)).toBeVisible();
  }
  await app.screenshot("copy-export-sub-view");
});

test("Search Pages finds a body word, highlights it, and Cmd+1 opens the page", async ({
  app,
}) => {
  await app.seed(PAGES);
  // Before typing, Search Pages lists recently opened pages
  await app.open("Alpha");
  await expect(app.editor).toContainText("First line.");
  await app.open("Beta");
  await expect(app.editor).toContainText("Second body.");
  await app.openMenu();
  await openSubView(app, "Search pages");
  await expect(row(app, "Alpha")).toBeVisible();
  await expect(row(app, "Beta")).toBeVisible();

  await app.page.keyboard.type("budget");
  await expect(row(app, "Beta")).toBeHidden();
  const hit = row(app, "Alpha");
  await expect(hit).toContainText("The quarterly Budget review.");
  await expect(hit.locator("mark")).toHaveText("Budget");
  await app.screenshot("search-results");

  await app.page.keyboard.press("ControlOrMeta+1");
  await expect(app.menu).toBeHidden();
  await expect(app.editor).toContainText("The quarterly Budget review.");
});

test("Down then Enter on an empty result list does nothing", async ({
  app,
}) => {
  const errors: Error[] = [];
  app.page.on("pageerror", (err) => errors.push(err));
  await app.seed(PAGES);
  await app.openMenu();
  await openSubView(app, "Search pages");
  await app.page.keyboard.type("zzzz");
  await expect(app.menu).toContainText('No results for "zzzz".');

  await app.page.keyboard.press("ArrowDown");
  await app.page.keyboard.press("Enter");
  await expect(app.menu).toBeVisible();
  await app.screenshot("no-results");
  expect(errors).toEqual([]);
});

test("opening a page from the menu in Settings leaves Settings", async ({
  app,
}) => {
  const settings = app.page.getByRole("heading", {
    name: "Workspace",
    exact: true,
  });
  async function runFromSettings(filter: string) {
    await app.page.keyboard.press("ControlOrMeta+Comma");
    await expect(settings).toBeVisible();
    await app.openMenu();
    await input(app).fill(filter);
    await app.page.keyboard.press("Enter");
    await expect(app.menu).toBeHidden();
    await expect(settings).toBeHidden();
  }
  await app.seed(PAGES);

  await runFromSettings("Beta");
  await expect(app.editor).toContainText("Second body.");
  await app.screenshot("page-from-settings");

  // The page that is already open
  await runFromSettings("Beta");
  await expect(app.editor).toContainText("Second body.");

  await runFromSettings("New page");
  await expect(app.editor).not.toContainText("Second body.");
});

test("a page pinned or unpinned in the sidebar moves in the menu's matches at once", async ({
  app,
}) => {
  await app.seed({
    "Plan A.md": "# Plan A\n",
    "Plan B.md": "# Plan B\n",
  });
  const matches = app.menu.getByRole("button").filter({ hasText: "Plan " });
  async function matchOrder(expected: RegExp[]) {
    await app.openMenu();
    await input(app).fill("Plan");
    await expect(matches).toHaveText(expected);
    await app.page.keyboard.press("Escape");
    await expect(app.menu).toBeHidden();
  }
  const pinMenu = (label: string) => app.rowMenu("Plan B", label);
  // Plan A newest, so only a pin puts Plan B first
  await app.writeExternally("Plan A.md", "# Plan A\n\nEdited.\n");

  await matchOrder([/Plan A/, /Plan B/]);

  await pinMenu("Pin");
  await app.openMenu();
  await input(app).fill("Plan");
  await expect(matches).toHaveText([/Plan B/, /Plan A/]);
  await app.screenshot("pinned-match-first");
  await app.page.keyboard.press("Escape");

  await pinMenu("Unpin");
  await matchOrder([/Plan A/, /Plan B/]);
});

test("Delete page asks once, shows Deleting… while it runs, then deletes", async ({
  app,
}) => {
  await app.seed(PAGES);
  await app.open("Alpha");
  await expect(app.editor).toContainText("First line.");
  await app.openMenu();
  await input(app).fill("Delete page");
  await app.page.keyboard.press("Enter");

  const dialog = app.page.getByRole("alertdialog");
  await expect(dialog).toContainText('Delete "Alpha"?');
  await expect(app.menu).toBeHidden();
  await app.hold("delete_page");
  await dialog.getByRole("button", { name: "Delete" }).click();
  const deleting = dialog.getByRole("button", { name: "Deleting…" });
  await expect(deleting).toBeDisabled();
  await app.screenshot("command-menu-deleting");

  await app.release("delete_page");
  await expect(dialog).toBeHidden();
  await expect.poll(() => app.fileList()).toEqual(["Beta.md"]);
});
