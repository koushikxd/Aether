import { expect, test, type AetherApp } from "./app";

const PAGES = {
  "Alpha.md": "# Alpha\n\nAlpha body.\n",
  "Beta.md": "# Beta\n\nBeta body.\n",
  "Gamma.md": "# Gamma\n\nGamma body.\n",
};

function menuRow(app: AetherApp, label: string) {
  return app.menu.getByRole("button").filter({ hasText: label });
}

function shortcutOf(app: AetherApp, label: string) {
  return menuRow(app, label).locator("kbd");
}

async function closeMenu(app: AetherApp) {
  await app.page.keyboard.press("Escape");
  await expect(app.menu).toBeHidden();
}

test("a menu opened right after the last one closed keeps the focus", async ({
  app,
}) => {
  await app.seed(PAGES);
  await app.openRow("Alpha");
  await app.openRow("Beta");
  await app.page.keyboard.press("ControlOrMeta+Shift+o");
  await expect(app.menu.getByRole("textbox")).toBeFocused();

  // Both keys in one task, so the second menu opens before the next frame.
  await app.page.evaluate(() => {
    const mod = navigator.platform.includes("Mac")
      ? { metaKey: true }
      : { ctrlKey: true };
    for (const init of [
      { key: "Enter" },
      { key: "O", code: "KeyO", shiftKey: true, ...mod },
    ]) {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
    }
  });
  await expect(app.menu.getByRole("textbox")).toBeFocused();
  await app.page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  await expect(app.menu.getByRole("textbox")).toBeFocused();
});

test("Cmd+Shift+O preselects the previous page, so Enter switches back to it", async ({
  app,
}) => {
  await app.seed(PAGES);
  await app.openRow("Alpha");
  await app.openRow("Beta");

  await app.page.keyboard.press("ControlOrMeta+Shift+o");
  await expect(
    app.menu.getByText("Recent pages", { exact: true }),
  ).toBeVisible();
  await app.screenshot("recent-pages-previous-selected");
  await app.page.keyboard.press("Enter");
  await expect(app.menu).toBeHidden();
  await expect(app.editor).toContainText("Alpha body.");

  // And back again
  await app.page.keyboard.press("ControlOrMeta+Shift+o");
  await expect(app.menu.getByRole("textbox")).toBeFocused();
  await app.page.keyboard.press("Enter");
  await expect(app.editor).toContainText("Beta body.");

  await app.openMenu();
  await expect(shortcutOf(app, "Recent pages")).toHaveText(/O$/);
});

test("recent pages are listed newest first and survive a reload", async ({
  app,
}) => {
  await app.seed(PAGES);
  // An open order that differs from the sidebar's (seed) order
  await app.openRow("Alpha");
  await app.openRow("Gamma");
  await app.openRow("Alpha");

  await app.reload();
  await app.openMenu();
  await app.menu.getByRole("textbox").fill("Recent pages");
  await app.page.keyboard.press("Enter");
  // Pages never opened are not recent
  await expect(app.menu.getByRole("button")).toHaveText([/Alpha/, /Gamma/]);
  await app.screenshot("recent-pages-after-reload");
});

test("a page moved after it was opened stays in recent pages", async ({
  app,
}) => {
  await app.seed({ ...PAGES, "Box.md": "# Box\n\nBox body.\n" });
  await app.openRow("Alpha");
  await app.openRow("Gamma");
  await app.drag("Alpha", "Box");
  await expect.poll(() => app.file("Box/Alpha.md")).toBeDefined();

  await app.openMenu();
  await app.menu.getByRole("textbox").fill("Recent pages");
  await app.page.keyboard.press("Enter");
  await expect(app.menu.getByRole("button")).toHaveText([/Gamma/, /Alpha/]);
  await app.screenshot("recent-pages-after-move");
});

test("Cmd+[ and Cmd+] move back and forward through opened pages", async ({
  app,
}) => {
  await app.seed(PAGES);
  await app.openRow("Alpha");

  // Nothing to go back or forward to yet
  await app.openMenu();
  await expect(menuRow(app, "Go back")).toBeHidden();
  await expect(menuRow(app, "Go forward")).toBeHidden();
  await closeMenu(app);

  await app.openRow("Beta");
  await app.openRow("Gamma");

  await app.page.keyboard.press("ControlOrMeta+BracketLeft");
  await expect(app.editor).toContainText("Beta body.");
  await app.page.keyboard.press("ControlOrMeta+BracketLeft");
  await expect(app.editor).toContainText("Alpha body.");
  await app.page.keyboard.press("ControlOrMeta+BracketRight");
  await expect(app.editor).toContainText("Beta body.");

  await app.openMenu();
  await expect(shortcutOf(app, "Go back")).toHaveText(/\[$/);
  await expect(shortcutOf(app, "Go forward")).toHaveText(/]$/);
  await app.screenshot("back-forward-commands");
  await menuRow(app, "Go back").click();
  await expect(app.editor).toContainText("Alpha body.");

  // Opening a page from Alpha drops the forward entries (Beta, Gamma)
  await app.openRow("Gamma");
  await app.page.keyboard.press("ControlOrMeta+BracketLeft");
  await expect(app.editor).toContainText("Alpha body.");
  await app.page.keyboard.press("ControlOrMeta+BracketRight");
  await expect(app.editor).toContainText("Gamma body.");
});

test("Cmd+Shift+N creates and opens a sub-page of the open page", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n\nPage body.\n",
  });

  // No page open: no command, and the key does nothing
  await app.openMenu();
  await expect(menuRow(app, "New sub-page")).toBeHidden();
  await closeMenu(app);
  await app.page.keyboard.press("ControlOrMeta+Shift+n");

  await app.openRow("Page");
  await app.page.keyboard.press("ControlOrMeta+Shift+n");
  await expect.poll(() => app.file("Page/Untitled.md")).toBe("");
  await expect(app.editor.locator("h1")).toHaveText("");
  // The tree expands only when the user expands it
  await expect(app.row("Page")).toHaveAttribute("aria-expanded", "false");
  expect(await app.fileList()).toEqual(["Page.md", "Page/Untitled.md"]);
  await app.screenshot("new-sub-page-shortcut");

  await app.openMenu();
  await expect(shortcutOf(app, "New sub-page")).toHaveText(/N$/);
});

test("Cmd+Alt+Up opens the parent page", async ({ app }) => {
  // Seeded files share a modified time, so the sidebar keeps this order:
  // Sibling sits between Page and Child
  await app.seed({
    "Page.md": "# Page\n\nPage body.\n",
    "Page/Sibling.md": "# Sibling\n\nSibling body.\n",
    "Page/Child.md": "# Child\n\nChild body.\n",
  });

  await app.openRow("Page");
  await app.openMenu();
  await expect(menuRow(app, "Go to parent page")).toBeHidden();
  await closeMenu(app);

  // From the sidebar, where plain arrows move between rows
  await app.expand("Page");
  await app.openRow("Child");
  await app.page.keyboard.press("ControlOrMeta+Alt+ArrowUp");
  await expect(app.editor).toContainText("Page body.");
  await app.screenshot("parent-page");

  // From the editor, and from the menu command
  await app.openRow("Sibling");
  await app.editor.getByText("Sibling body.", { exact: true }).click();
  await app.page.keyboard.press("ControlOrMeta+Alt+ArrowUp");
  await expect(app.editor).toContainText("Page body.");

  await app.openRow("Child");
  await app.openMenu();
  await expect(shortcutOf(app, "Go to parent page")).toHaveText(/↑$/);
  await menuRow(app, "Go to parent page").click();
  await expect(app.editor).toContainText("Page body.");
});
