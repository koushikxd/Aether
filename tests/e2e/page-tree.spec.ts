import { expect, SETTINGS, test, type AetherApp } from "./app";

function tree(app: AetherApp) {
  return app.sidebar.locator("[data-page-tree]");
}

function pinned(app: AetherApp) {
  return app.sidebar.getByRole("region", { name: "Pinned" });
}

function toggle(app: AetherApp, name: string) {
  return app.row(name).locator("[data-sub-pages-toggle]");
}

async function touch(app: AetherApp, id: string) {
  const name = id.split("/").pop() ?? id;
  await app.writeExternally(`${id}.md`, `# ${name}\n\n${name} body.!`);
}

function movePickerTitle(app: AetherApp) {
  return app.page.locator("[data-move-picker]").getByRole("heading");
}

test("pages nest under their parent, the newest top-level page first and sub-pages oldest first, and collapse", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({ pinnedPageIds: ["Gamma"] }),
    ".aether/created.tsv":
      "100\tAlpha\n200\tBeta\n300\tGamma\n400\tBeta/One\n500\tBeta/Two\n600\tBeta/Two/Deep\n",
    "Alpha.md": "# Alpha\n\nAlpha body.\n",
    "Beta.md": "# Beta\n\nBeta body.\n",
    "Gamma.md": "# Gamma\n\nGamma body.\n",
    "Beta/One.md": "# One\n\nOne body.\n",
    "Beta/Two.md": "# Two\n\nTwo body.\n",
    "Beta/Two/Deep.md": "# Deep\n\nDeep body.\n",
  });

  await expect(app.row("Beta")).toHaveAttribute("aria-expanded", "false");
  await expect(app.row("One")).toBeHidden();
  await toggle(app, "Beta").click();
  await expect(app.row("Two")).toHaveAttribute("aria-expanded", "false");
  await toggle(app, "Two").click();
  await expect(app.row("Beta")).toHaveAttribute("aria-expanded", "true");
  await expect(app.row("Two")).toHaveAttribute("aria-expanded", "true");
  expect(await app.indent("One")).toBeGreaterThan(await app.indent("Beta"));
  expect(await app.indent("Deep")).toBeGreaterThan(await app.indent("Two"));
  await expect(app.row("Alpha")).not.toHaveAttribute("aria-expanded");

  await expect(tree(app).getByRole("button")).toHaveText([
    "Gamma",
    "Beta",
    "One",
    "Two",
    "Deep",
    "Alpha",
  ]);
  await app.screenshot("page-tree");

  await toggle(app, "Beta").click();
  await expect(app.row("Beta")).toHaveAttribute("aria-expanded", "false");
  await expect(app.row("One")).toBeHidden();
  await expect(app.row("Deep")).toBeHidden();

  await app.reload();
  await expect(app.row("Beta")).toHaveAttribute("aria-expanded", "false");
  await expect(app.row("One")).toBeHidden();
  await toggle(app, "Beta").click();
  await expect(app.row("Deep")).toBeVisible();
  await app.screenshot("page-tree-expanded-again");
});

test("a pinned sub-page shows in Pinned and still under its page", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n",
    "Page/Child.md": "# Child\n\nChild body.\n",
    "Other.md": "# Other\n",
  });
  await expect(pinned(app)).toHaveCount(0);
  await app.expand("Page");

  await app.rowMenu("Child", "Pin");

  const pinnedChild = pinned(app).getByRole("button", {
    name: "Child",
    exact: true,
  });
  await expect(pinnedChild).toBeVisible();
  await expect(pinned(app).getByRole("button")).toHaveCount(1);
  await expect(app.row("Child")).toBeVisible();
  expect(await app.indent("Child")).toBeGreaterThan(await app.indent("Page"));
  await app.screenshot("pinned-sub-page");

  await pinnedChild.click();
  await expect(app.editor).toContainText("Child body.");

  await pinnedChild.click({ button: "right" });
  await app.page.getByRole("menuitem", { name: "Unpin", exact: true }).click();
  await expect(pinned(app)).toHaveCount(0);
  await expect(app.row("Child")).toBeVisible();
});

test("the + on a row creates a sub-page of that page, expanding it", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n",
    "Page/Old.md": "# Old\n",
    "Other.md": "# Other\n\nOther body.\n",
  });
  await app.row("Other").click();
  await expect(app.row("Page")).toHaveAttribute("aria-expanded", "false");
  await expect(app.row("Old")).toBeHidden();

  await app.row("Page").hover();
  await app.row("Page").locator("[data-new-sub-page]").click();

  await expect.poll(() => app.file("Page/Untitled.md")).toBe("");
  await expect(app.editor.locator("h1")).toHaveText("");
  await expect(app.row("Page")).toHaveAttribute("aria-expanded", "true");
  await expect(app.row("Untitled")).toBeVisible();
  expect(await app.indent("Untitled")).toBeGreaterThan(
    await app.indent("Page"),
  );
  await app.screenshot("new-sub-page-from-row-plus");
});

test("Cmd+N and the header + create a top-level page while a sub-page is open", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n",
    "Page/Child.md": "# Child\n\nChild body.\n",
  });

  await app.expand("Page");
  await app.row("Child").click();
  await expect(app.editor).toContainText("Child body.");
  await app.page.keyboard.press("ControlOrMeta+n");
  await expect.poll(() => app.file("Untitled.md")).toBe("");
  await expect(app.editor.locator("h1")).toHaveText("");

  await app.row("Child").click();
  await expect(app.editor).toContainText("Child body.");
  await app.sidebar.getByRole("button", { name: /^New page/ }).click();
  await expect.poll(() => app.file("Untitled-1.md")).toBe("");

  const pagePaths = Object.keys(await app.files()).filter((p) =>
    p.endsWith(".md"),
  );
  pagePaths.sort();
  expect(pagePaths).toEqual([
    "Page.md",
    "Page/Child.md",
    "Untitled-1.md",
    "Untitled.md",
  ]);
  await app.screenshot("top-level-pages-created");
});

test("Move to... in the row menu and the selection bar opens the picker", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n",
    "Page/Child.md": "# Child\n",
    "Other.md": "# Other\n",
  });

  await app.expand("Page");
  await app.rowMenu("Child", "Move to...");
  await expect(movePickerTitle(app)).toHaveText("Move to");
  await app.page.keyboard.press("Escape");
  await expect(movePickerTitle(app)).toBeHidden();

  await app.rowMenu("Page", "Select multiple");
  await app.row("Child").click();
  await app.row("Other").click();
  const bar = app.sidebar.locator("[data-selection-bar]");
  await expect(bar).toContainText("3 selected");
  await app.screenshot("selection-bar-move");
  await bar.getByRole("button", { name: "Move to..." }).click();

  await expect(movePickerTitle(app)).toHaveText("Move 2 pages to");
});

test("arrow keys outside the tree follow the tree order", async ({ app }) => {
  await app.seed({
    "Alpha.md": "# Alpha\n\nAlpha body.",
    "Alpha/Child.md": "# Child\n\nChild body.",
    "Zed.md": "# Zed\n\nZed body.",
  });
  await touch(app, "Zed");
  await touch(app, "Alpha");
  await app.row("Alpha").click();
  await expect(app.editor).toContainText("Alpha body.");
  await toggle(app, "Alpha").click();
  await expect(app.row("Child")).toBeVisible();

  await app.page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await app.page.keyboard.press("ArrowDown");

  await expect(app.editor).toContainText("Child body.");
  await app.screenshot("arrow-down-follows-tree");
});

test("the tree does not follow the open page: it neither expands nor scrolls", async ({
  app,
}) => {
  const fillers = Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => [
      `Filler ${String(i).padStart(2, "0")}.md`,
      `# Filler ${i}\n`,
    ]),
  );
  const created = Object.keys(fillers)
    .map((file, i) => `${100 + i}\t${file.replace(".md", "")}\n`)
    .join("");
  await app.seed({
    ...fillers,
    ".aether/created.tsv": `${created}1000\tParent\n1001\tParent/Child\n`,
    "Parent.md": "# Parent\n\n[Child](Parent/Child.md)\n",
    "Parent/Child.md": "# Child\n\nChild body.\n",
  });
  const first = "Filler 39";
  const last = "Filler 0";
  const scroller = app.sidebar.locator("[data-page-list]").locator("..");
  const scrollTo = (top: number) =>
    scroller.evaluate((el, to) => {
      el.scrollTop = to;
    }, top);

  await app.openRow("Parent");
  await app.editor.getByRole("link", { name: "Child" }).click();
  await expect(app.editor).toContainText("Child body.");
  await expect(app.row("Parent")).toHaveAttribute("aria-expanded", "false");
  await expect(app.row("Child")).toBeHidden();

  await app.row(first).click();
  await scrollTo(1e6);
  await app.row(last).click({ modifiers: ["ControlOrMeta"] });
  await expect(app.editor.locator("h1").first()).toHaveText(last);
  await scrollTo(0);
  const strip = app.page.getByRole("tablist", { name: "Open pages" });
  await strip.getByRole("tab", { name: first, exact: true }).click();
  await strip.getByRole("tab", { name: last, exact: true }).click();
  await expect(app.editor.locator("h1").first()).toHaveText(last);
  await app.page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  await expect(app.row(first)).toBeInViewport();
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);
  await app.screenshot("tree-ignores-open-page");
});

test("right-click and the ... on a row open the row menu, the ... below it", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n",
    "Page/Child.md": "# Child\n",
  });
  await app.expand("Page");
  const items = [
    "Pin",
    "New sub-page",
    "Duplicate",
    "Copy file path",
    "Select multiple",
    "Make private",
    "Move to...",
    "Move to parent page",
    "Delete",
  ];

  await app.row("Child").click({ button: "right" });
  await expect(app.page.getByRole("menuitem")).toHaveText(items);
  await app.screenshot("row-menu");
  await app.page.keyboard.press("Escape");
  await expect(app.page.getByRole("menu")).toHaveCount(0);

  await app.row("Child").hover();
  const more = app.row("Child").locator("[data-row-menu]");
  const button = await more.boundingBox();
  await more.click();
  await expect(app.page.getByRole("menuitem")).toHaveText(items);
  const menu = await app.page.getByRole("menu").boundingBox();
  expect(menu!.y).toBeGreaterThanOrEqual(button!.y + button!.height);
  await app.screenshot("row-more-menu");

  await app.page.keyboard.press("Escape");
  await expect(app.editor).toBeHidden();
});

test("Delete and Cmd+Backspace in the page list ask before deleting the selected page", async ({
  app,
}) => {
  await app.seed({
    "Alpha.md": "# Alpha\n\nAlpha body.",
    "Beta.md": "# Beta\n\nBeta body.",
  });
  await app.row("Alpha").click();
  await expect(app.editor).toContainText("Alpha body.");
  const dialog = app.page.getByRole("alertdialog");

  await app.page.keyboard.press("Delete");
  await expect(dialog).toContainText('Delete "Alpha"?');
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(await app.file("Alpha.md")).toBeDefined();

  await app.row("Alpha").click();
  await app.page.keyboard.press("ControlOrMeta+Backspace");
  await expect(dialog).toContainText('Delete "Alpha"?');
  await app.screenshot("delete-key-dialog");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => app.file("Alpha.md")).toBeUndefined();
  await expect(app.row("Alpha")).toHaveCount(0);
});

test("the delete dialog shows why it cannot count sub-pages, and Cancel still closes it", async ({
  app,
}) => {
  await app.seed({ "Alpha.md": "# Alpha\n\nAlpha body." });
  await app.fail("sub_page_counts", "Could not read the sub-pages of Alpha.");
  await app.row("Alpha").click();
  const dialog = app.page.getByRole("alertdialog");

  await app.page.keyboard.press("Delete");
  await expect(dialog).toContainText("Could not read the sub-pages of Alpha.");
  await expect(dialog.getByRole("button", { name: "Delete" })).toBeDisabled();
  await app.screenshot("delete-dialog-count-failed");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(await app.file("Alpha.md")).toBeDefined();
});
