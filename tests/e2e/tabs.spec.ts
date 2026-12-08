import { expect, test, type AetherApp } from "./app";

const PAGES = {
  "Alpha.md": "# Alpha\n\nAlpha body.\n",
  "Beta.md": "# Beta\n\nBeta body.\n",
  "Gamma.md": "# Gamma\n\nGamma body.\n",
};

function strip(app: AetherApp) {
  return app.page.getByRole("tablist", { name: "Open pages" });
}

function tab(app: AetherApp, name: string) {
  return strip(app).getByRole("tab", { name, exact: true });
}

const LONG = `# Long\n\nLong body.\n\n${Array.from(
  { length: 150 },
  (_, i) => `Line ${i}`,
).join("\n\n")}\n`;

async function expectTabs(app: AetherApp, names: string[], active: string) {
  await expect(strip(app).getByRole("tab")).toHaveText(names);
  await expect(tab(app, active)).toHaveAttribute("aria-selected", "true");
  await expect(app.editor).toContainText(`${active} body.`);
}

async function newTabFromSidebar(app: AetherApp, name: string) {
  await app.row(name).click({ modifiers: ["ControlOrMeta"] });
  await expect(app.editor).toContainText(`${name} body.`);
}

async function newTabFromPalette(app: AetherApp, name: string) {
  await app.page.keyboard.press("ControlOrMeta+t");
  const input = app.menu.getByRole("textbox");
  await expect(input).toBeFocused();
  await input.fill(name);
  await expect(app.menu.getByRole("button").first()).toContainText(name);
  await app.page.keyboard.press("Enter");
  await expect(app.menu).toBeHidden();
  await expect(app.editor).toContainText(`${name} body.`);
}

test.describe("tab state", () => {
  test("a plain open replaces the page in the active tab", async ({ app }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await expectTabs(app, ["Alpha"], "Alpha");
    await app.openRow("Beta");
    await expectTabs(app, ["Beta"], "Beta");
  });

  test("Cmd+T lists recent pages and opens the pick in a new tab; Esc opens nothing", async ({
    app,
  }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await app.openRow("Beta");

    await app.page.keyboard.press("ControlOrMeta+t");
    await expect(app.menu.getByRole("textbox")).toBeFocused();
    await expect(app.menu.getByRole("button")).toHaveText([/Beta/, /Alpha/]);
    await app.screenshot("cmd-t-recent-pages");
    await app.page.keyboard.press("Escape");
    await expect(app.menu).toBeHidden();
    await expect(app.editor).toBeFocused();
    await expectTabs(app, ["Beta"], "Beta");

    await newTabFromPalette(app, "Gamma");
    await expectTabs(app, ["Beta", "Gamma"], "Gamma");
  });

  test("opening a page that has a tab focuses that tab", async ({ app }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await app.openRow("Alpha");
    await expectTabs(app, ["Alpha", "Beta"], "Alpha");
    await newTabFromPalette(app, "Beta");
    await expectTabs(app, ["Alpha", "Beta"], "Beta");
  });

  test("back and forward follow the active tab's own history", async ({
    app,
  }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await app.openRow("Beta");
    await newTabFromPalette(app, "Gamma");

    await app.page.keyboard.press("ControlOrMeta+BracketLeft");
    await expectTabs(app, ["Beta", "Gamma"], "Gamma");

    await tab(app, "Beta").click();
    await app.page.keyboard.press("ControlOrMeta+BracketLeft");
    await expectTabs(app, ["Alpha", "Gamma"], "Alpha");
    await app.page.keyboard.press("ControlOrMeta+BracketRight");
    await expectTabs(app, ["Beta", "Gamma"], "Beta");
  });

  test("tabs and the active tab survive a reload", async ({ app }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await newTabFromPalette(app, "Gamma");
    await tab(app, "Beta").click();
    await expect(app.editor).toContainText("Beta body.");

    await app.reload();
    await expectTabs(app, ["Alpha", "Beta", "Gamma"], "Beta");
  });

  test("a deleted page closes its tab and a renamed page keeps its tab", async ({
    app,
  }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await newTabFromPalette(app, "Gamma");

    await app.rowMenu("Beta", "Delete");
    await app.page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click();
    await expectTabs(app, ["Alpha", "Gamma"], "Gamma");

    await app.editor.locator("h1").click();
    await app.page.keyboard.press("End");
    await app.page.keyboard.type(" Two");
    await expect.poll(() => app.file("Gamma Two.md")).toContain("Gamma body.");
    await expect(strip(app).getByRole("tab")).toHaveText([
      "Alpha",
      "Gamma Two",
    ]);
    await tab(app, "Alpha").click();
    await tab(app, "Gamma Two").click();
    await expect(app.editor).toContainText("Gamma body.");
    await app.screenshot("tabs-after-delete-and-rename");
  });

  test("a moved page's tab follows it", async ({ app }) => {
    await app.seed({
      ...PAGES,
      "Box.md": "# Box\n",
      "Box/Inside.md": "# Inside\n\nInside body.\n",
    });
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await app.page.evaluate(() => {
      if (window.aetherFake) window.aetherFake.holdMoveReplies = true;
    });
    await app.drag("Alpha", "Box");
    await expect.poll(() => app.file("Box/Alpha.md")).toBeDefined();
    await app.page.keyboard.press("ControlOrMeta+1");
    await app.page.evaluate(() => window.aetherFake?.releaseMoveReplies());
    await expectTabs(app, ["Alpha", "Beta"], "Alpha");
  });

  test("switching tabs restores the scroll position", async ({ app }) => {
    await app.seed({ ...PAGES, "Long.md": LONG });
    await app.openRow("Long");
    const scroller = app.page.locator("[data-editor-scroll]");
    await expect(app.editor).toContainText("Line 149");
    await scroller.evaluate((el) => el.scrollTo(0, 1500));
    await newTabFromPalette(app, "Alpha");
    await tab(app, "Long").click();
    await expect(app.editor).toContainText("Long body.");
    await expect
      .poll(() => scroller.evaluate((el) => Math.round(el.scrollTop)))
      .toBe(1500);
  });

  test("leaving a tab before its page loads keeps its saved scroll", async ({
    app,
  }) => {
    await app.seed({ ...PAGES, "Long.md": LONG });
    await app.openRow("Long");
    const scroller = app.page.locator("[data-editor-scroll]");
    await expect(app.editor).toContainText("Line 149");
    await scroller.evaluate((el) => el.scrollTo(0, 1500));
    await newTabFromPalette(app, "Alpha");
    await newTabFromPalette(app, "Beta");
    await tab(app, "Alpha").click();
    await expect(app.editor).toContainText("Alpha body.");

    await app.hold("read_page");
    await tab(app, "Long").click();
    await tab(app, "Beta").click();
    await app.release("read_page");
    await expect(app.editor).toContainText("Beta body.");

    await tab(app, "Long").click();
    await expect(app.editor).toContainText("Long body.");
    await expect
      .poll(() => scroller.evaluate((el) => Math.round(el.scrollTop)))
      .toBe(1500);
  });

  test("opening a tab's page from the sidebar restores its scroll", async ({
    app,
  }) => {
    await app.seed({ ...PAGES, "Long.md": LONG });
    await app.openRow("Long");
    const scroller = app.page.locator("[data-editor-scroll]");
    await expect(app.editor).toContainText("Line 149");
    await scroller.evaluate((el) => el.scrollTo(0, 1500));
    await newTabFromPalette(app, "Alpha");
    await app.openRow("Long");
    await expectTabs(app, ["Long", "Alpha"], "Long");
    await expect(app.editor).toContainText("Long body.");
    await expect
      .poll(() => scroller.evaluate((el) => Math.round(el.scrollTop)))
      .toBe(1500);
  });
});

test.describe("tab strip", () => {
  test("close activates the right neighbor, then the left; closing the last tab shows the home view", async ({
    app,
  }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await newTabFromPalette(app, "Gamma");
    await tab(app, "Beta").click();

    await strip(app).getByRole("button", { name: "Close Beta" }).click();
    await expectTabs(app, ["Alpha", "Gamma"], "Gamma");
    await strip(app).getByRole("button", { name: "Close Gamma" }).click();
    await expectTabs(app, ["Alpha"], "Alpha");
    await strip(app).getByRole("button", { name: "Close Alpha" }).click();
    await expect(app.page.locator("[data-home]")).toBeVisible();
  });

  test("a tab's x shows only while its tab is hovered, with a pointer cursor", async ({
    app,
  }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    const closeAlpha = strip(app).getByRole("button", { name: "Close Alpha" });
    const closeBeta = strip(app).getByRole("button", { name: "Close Beta" });

    await app.page.mouse.move(5, 600);
    await expect(closeBeta).toHaveCSS("opacity", "0");
    await expect(closeAlpha).toHaveCSS("opacity", "0");
    await tab(app, "Beta").hover();
    await expect(closeBeta).toHaveCSS("opacity", "1");
    await expect(closeBeta).toHaveCSS("cursor", "pointer");
    await tab(app, "Alpha").hover();
    await expect(closeAlpha).toHaveCSS("opacity", "1");
    await expect(closeBeta).toHaveCSS("opacity", "0");
    await app.screenshot("tab-strip-close-on-hover");
  });

  test("the first tab starts at the sidebar's edge", async ({ app }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    const sidebar = await app.sidebar.boundingBox();
    const first = await tab(app, "Alpha").boundingBox();
    if (!sidebar || !first) throw new Error("The header is not laid out");
    expect(first.x).toBe(sidebar.x + sidebar.width);
    await app.screenshotThemes("tab-strip-start");
  });

  test("the + after the tabs opens a page in a new tab", async ({ app }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await app.page.getByRole("button", { name: "New tab" }).click();
    const input = app.menu.getByRole("textbox");
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute(
      "placeholder",
      "Open a page in a new tab...",
    );
    await app.screenshot("tab-strip-new-tab");
    await input.fill("Beta");
    await expect(app.menu.getByRole("button").first()).toContainText("Beta");
    await app.page.keyboard.press("Enter");
    await expectTabs(app, ["Alpha", "Beta"], "Beta");
  });

  test("tabs reorder by drag", async ({ app }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await newTabFromPalette(app, "Gamma");

    const from = await tab(app, "Gamma").boundingBox();
    const to = await tab(app, "Alpha").boundingBox();
    if (!from || !to) throw new Error("tabs are not visible");
    const { mouse } = app.page;
    await mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await mouse.down();
    await mouse.move(from.x + from.width / 2 - 10, from.y + from.height / 2, {
      steps: 3,
    });
    await mouse.move(to.x + 5, to.y + to.height / 2, { steps: 10 });
    await mouse.up();
    await expect(strip(app).getByRole("tab")).toHaveText([
      "Gamma",
      "Alpha",
      "Beta",
    ]);
    await app.reload();
    await expect(strip(app).getByRole("tab")).toHaveText([
      "Gamma",
      "Alpha",
      "Beta",
    ]);
  });

  test("with more tabs than fit, the strip scrolls to the active tab", async ({
    app,
  }) => {
    const names = Array.from({ length: 12 }, (_, i) => `Note ${i + 1}`);
    await app.seed(
      Object.fromEntries(
        names.map((n) => [`${n}.md`, `# ${n}\n\n${n} body.\n`]),
      ),
    );
    await app.openRow(names[0]);
    for (const name of names.slice(1)) {
      await app.row(name).click({ modifiers: ["ControlOrMeta"] });
    }
    await expect(strip(app).getByRole("tab")).toHaveCount(12);
    await expect(tab(app, "Note 1")).not.toBeInViewport();
    await expect(tab(app, "Note 12")).toBeInViewport();
    await app.screenshot("many-tabs");

    await app.page.keyboard.press("ControlOrMeta+1");
    await expect(app.editor).toContainText("Note 1 body.");
    await expect(tab(app, "Note 1")).toBeInViewport();
    await expect(tab(app, "Note 12")).not.toBeInViewport();
  });
});

test.describe("tab shortcuts", () => {
  test("Cmd+1..8 go to that tab and Cmd+9 to the last", async ({ app }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await newTabFromPalette(app, "Gamma");

    await app.page.keyboard.press("ControlOrMeta+1");
    await expectTabs(app, ["Alpha", "Beta", "Gamma"], "Alpha");
    await app.page.keyboard.press("ControlOrMeta+2");
    await expectTabs(app, ["Alpha", "Beta", "Gamma"], "Beta");
    await app.page.keyboard.press("ControlOrMeta+9");
    await expectTabs(app, ["Alpha", "Beta", "Gamma"], "Gamma");
    await app.page.keyboard.press("ControlOrMeta+5");
    await expectTabs(app, ["Alpha", "Beta", "Gamma"], "Gamma");
  });

  test("with the command menu open, Cmd+1 runs its row instead", async ({
    app,
  }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await app.page.keyboard.press("ControlOrMeta+Shift+o");
    await expect(app.menu.getByRole("textbox")).toBeFocused();
    await app.page.keyboard.press("ControlOrMeta+1");
    await expect(app.menu).toBeHidden();
    await expectTabs(app, ["Alpha", "Beta"], "Beta");
  });

  test("Ctrl+Tab and Ctrl+Shift+Tab cycle tabs, wrapping", async ({ app }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await newTabFromPalette(app, "Gamma");

    await app.page.keyboard.press("Control+Tab");
    await expectTabs(app, ["Alpha", "Beta", "Gamma"], "Alpha");
    await app.page.keyboard.press("Control+Shift+Tab");
    await expectTabs(app, ["Alpha", "Beta", "Gamma"], "Gamma");
    await app.page.keyboard.press("Control+Shift+Tab");
    await expectTabs(app, ["Alpha", "Beta", "Gamma"], "Beta");
  });

  test("Cmd+W closes the tab, Cmd+Shift+T reopens it, the last Cmd+W shows the home view, and one more closes the window", async ({
    app,
  }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromPalette(app, "Beta");
    await newTabFromPalette(app, "Gamma");
    await tab(app, "Beta").click();

    await app.page.keyboard.press("ControlOrMeta+w");
    await expectTabs(app, ["Alpha", "Gamma"], "Gamma");
    await app.page.keyboard.press("ControlOrMeta+Shift+t");
    await expectTabs(app, ["Alpha", "Beta", "Gamma"], "Beta");
    expect(await app.calls("plugin:window|close")).toHaveLength(0);

    await app.page.keyboard.press("ControlOrMeta+w");
    await app.page.keyboard.press("ControlOrMeta+w");
    await expectTabs(app, ["Alpha"], "Alpha");
    expect(await app.calls("plugin:window|close")).toHaveLength(0);
    await app.page.keyboard.press("ControlOrMeta+w");
    await expect(app.page.locator("[data-home]")).toBeVisible();
    await expect(strip(app)).toHaveCount(0);
    expect(await app.calls("plugin:window|close")).toHaveLength(0);
    await app.screenshot("last-tab-closed-home");

    await app.page.keyboard.press("ControlOrMeta+Shift+t");
    await expectTabs(app, ["Alpha"], "Alpha");
    await app.page.keyboard.press("ControlOrMeta+w");
    await expect(app.page.locator("[data-home]")).toBeVisible();
    await app.page.keyboard.press("ControlOrMeta+w");
    await expect.poll(() => app.calls("plugin:window|close")).toHaveLength(1);
  });
});

test.describe("opening in a new tab", () => {
  test("Cmd+Enter on a command menu page opens it in a new tab", async ({
    app,
  }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await app.openMenu();
    await app.menu.getByRole("textbox").fill("Gamma");
    await expect(app.menu.getByRole("button").first()).toContainText("Gamma");
    await app.page.keyboard.press("ControlOrMeta+Enter");
    await expectTabs(app, ["Alpha", "Gamma"], "Gamma");
  });

  test("Cmd+click on a sidebar row opens it in a new tab", async ({ app }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");
    await newTabFromSidebar(app, "Beta");
    await expectTabs(app, ["Alpha", "Beta"], "Beta");
  });

  test("Cmd+click on a page link or wikilink opens it in a new tab", async ({
    app,
  }) => {
    await app.seed({
      ...PAGES,
      "Index.md": "# Index\n\nIndex body. [To Beta](Beta.md) and [[Gamma]]\n",
    });
    await app.openRow("Index");
    await app.editor
      .getByRole("link", { name: "To Beta" })
      .click({ modifiers: ["ControlOrMeta"] });
    await expectTabs(app, ["Index", "Beta"], "Beta");
    await tab(app, "Index").click();
    await app.editor
      .locator("[data-wikilink]")
      .click({ modifiers: ["ControlOrMeta"] });
    await expectTabs(app, ["Index", "Gamma", "Beta"], "Gamma");
    await tab(app, "Index").click();
    await app.editor.getByRole("link", { name: "To Beta" }).click();
    await expectTabs(app, ["Index", "Gamma", "Beta"], "Beta");
  });

  test("Duplicate in the command menu shows the copy during a move", async ({
    app,
  }) => {
    await app.seed({
      ...PAGES,
      "Box.md": "# Box\n",
      "Box/Inside.md": "# Inside\n\nInside body.\n",
    });
    await app.openRow("Alpha");
    await app.hold("move_page");
    await app.drag("Gamma", "Box");
    await app.openMenu();
    await app.menu.getByRole("textbox").fill("Duplicate page");
    await app.page.keyboard.press("Enter");
    await expect(strip(app).getByRole("tab")).toHaveCount(2);
    await expect(strip(app).getByRole("tab").nth(1)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(app.editor.locator("h1")).toHaveText("Alpha (Copy)");
    await app.release("move_page");
  });

  test("Cmd+N, Cmd+Shift+N, and Duplicate open their page in a new tab", async ({
    app,
  }) => {
    await app.seed(PAGES);
    await app.openRow("Alpha");

    await app.page.keyboard.press("ControlOrMeta+n");
    await expect(strip(app).getByRole("tab")).toHaveText(["Alpha", "Untitled"]);
    await tab(app, "Alpha").click();
    await expect(app.editor).toContainText("Alpha body.");

    await app.page.keyboard.press("ControlOrMeta+Shift+n");
    await expect.poll(() => app.file("Alpha/Untitled.md")).toBeDefined();
    await expect(strip(app).getByRole("tab")).toHaveCount(3);
    await expect(strip(app).getByRole("tab").nth(1)).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await tab(app, "Alpha").click();
    await expect(app.editor).toContainText("Alpha body.");
    await app.row("Alpha").focus();
    await app.page.keyboard.press("ControlOrMeta+d");
    await expect(strip(app).getByRole("tab")).toHaveCount(4);
    await expect(strip(app).getByRole("tab").nth(1)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(app.editor).toContainText("Alpha body.");
    await app.screenshot("created-pages-in-new-tabs");
  });
});

async function tabMenu(app: AetherApp, name: string, item: string) {
  await tab(app, name).click({ button: "right" });
  await app.page.getByRole("menuitem", { name: item, exact: true }).click();
}

test.describe("tab menu", () => {
  const FOUR = { ...PAGES, "Delta.md": "# Delta\n\nDelta body.\n" };

  async function openFour(app: AetherApp) {
    await app.seed(FOUR);
    await app.openRow("Alpha");
    for (const name of ["Beta", "Gamma", "Delta"]) {
      await newTabFromSidebar(app, name);
    }
    await expectTabs(app, ["Alpha", "Beta", "Gamma", "Delta"], "Delta");
  }

  test("a tab's right-click menu has the close items and the page items, without Select multiple", async ({
    app,
  }) => {
    await openFour(app);
    await tab(app, "Beta").click({ button: "right" });
    const menu = app.page.getByRole("menu");
    for (const item of [
      "Close tab",
      "Close other tabs",
      "Close tabs to the right",
      "Reveal in sidebar",
      "Pin",
      "New sub-page",
      "Duplicate",
      "Copy file path",
      "Move to...",
      "Delete",
    ]) {
      await expect(
        menu.getByRole("menuitem", { name: item, exact: true }),
      ).toBeVisible();
    }
    await expect(
      menu.getByRole("menuitem", { name: "Select multiple" }),
    ).toHaveCount(0);
    await app.screenshot("tab-menu");
  });

  test("page items act on the right-clicked tab's page, not the active one", async ({
    app,
  }) => {
    await openFour(app);
    await tabMenu(app, "Beta", "Pin");
    await expect(
      app.sidebar.getByRole("region", { name: "Pinned" }).getByRole("button"),
    ).toHaveText(["Beta"]);
    await expectTabs(app, ["Alpha", "Beta", "Gamma", "Delta"], "Delta");

    await tabMenu(app, "Gamma", "Delete");
    await app.page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click();
    await expect.poll(() => app.file("Gamma.md")).toBeUndefined();
    await expectTabs(app, ["Alpha", "Beta", "Delta"], "Delta");
  });

  test("Close tabs to the right, Close other tabs, and Close tab", async ({
    app,
  }) => {
    await openFour(app);
    await tabMenu(app, "Beta", "Close tabs to the right");
    await expectTabs(app, ["Alpha", "Beta"], "Beta");

    await tabMenu(app, "Alpha", "Close other tabs");
    await expectTabs(app, ["Alpha"], "Alpha");

    await tab(app, "Alpha").click({ button: "right" });
    await expect(
      app.page.getByRole("menuitem", { name: "Close other tabs" }),
    ).toHaveAttribute("data-disabled", "");
    await expect(
      app.page.getByRole("menuitem", { name: "Close tabs to the right" }),
    ).toHaveAttribute("data-disabled", "");
    await app.page
      .getByRole("menuitem", { name: "Close tab", exact: true })
      .click();
    await expect(strip(app).getByRole("tab")).toHaveCount(0);

    await app.page.keyboard.press("ControlOrMeta+Shift+t");
    await expectTabs(app, ["Alpha"], "Alpha");
  });

  test("the active tab takes the page's background and the others sit on the darker strip", async ({
    app,
  }) => {
    await openFour(app);
    const background = (name: string) =>
      tab(app, name)
        .locator("..")
        .evaluate((el) => getComputedStyle(el).backgroundColor);
    const page = await app.page
      .locator("[data-editor-content-area]")
      .evaluate((el) => {
        let node: Element | null = el;
        while (node) {
          const color = getComputedStyle(node).backgroundColor;
          if (color !== "rgba(0, 0, 0, 0)") return color;
          node = node.parentElement;
        }
        return "";
      });
    expect(await background("Delta")).toBe(page);
    expect(await background("Alpha")).not.toBe(page);
    expect(await background("Alpha")).toBe(await background("Beta"));
    await app.screenshotThemes("tab-strip");
  });
});
