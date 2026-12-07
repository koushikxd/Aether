import { expect, SETTINGS, test, type AetherApp } from "./app";

const FILLER = Array.from(
  { length: 60 },
  (_, i) => `Page ${String(i).padStart(2, "0")}`,
);

function files(settings: Record<string, unknown> = {}) {
  return {
    ...Object.fromEntries(
      FILLER.map((name) => [`${name}.md`, `# ${name}\n\nFiller.\n`]),
    ),
    "Zeta.md": "# Zeta\n\nZeta body.\n",
    "Zeta/Mid.md": "# Mid\n\nMid body.\n",
    "Zeta/Mid/Leaf.md": "# Leaf\n\nLeaf body.\n",
    "Zeta/Mid/Other.md": "# Other\n\nOther body.\n",
    [SETTINGS]: JSON.stringify({
      pageOrder: {
        ...Object.fromEntries(FILLER.map((name, i) => [name, i])),
        Zeta: FILLER.length,
      },
      ...settings,
    }),
  };
}

const title = (app: AetherApp) => app.editor.locator("h1").first();

async function openLeaf(app: AetherApp) {
  await app.open("Zeta/Mid/Leaf");
  await expect(title(app)).toHaveText("Leaf");
}

function scrollSidebar(app: AetherApp, top: number) {
  return app.sidebar
    .locator("[data-page-list]")
    .locator("..")
    .evaluate((el, to) => {
      el.scrollTop = to;
    }, top);
}

async function expectZetaCollapsed(app: AetherApp) {
  await scrollSidebar(app, 1e6);
  await expect(app.row("Zeta")).toHaveAttribute("aria-expanded", "false");
  await scrollSidebar(app, 0);
}

async function expectRevealed(app: AetherApp, name: string) {
  await expect(app.sidebar).toBeVisible();
  await expect(app.row("Zeta")).toHaveAttribute("aria-expanded", "true");
  await expect(app.row("Mid")).toHaveAttribute("aria-expanded", "true");
  await expect(app.row(name)).toBeInViewport({ ratio: 1 });
}

test("Reveal in sidebar shows the hidden sidebar, expands the page's parents, scrolls to its row, and flashes it", async ({
  app,
}) => {
  await app.seed(files());
  await openLeaf(app);
  await expectZetaCollapsed(app);
  await app.page.keyboard.press("ControlOrMeta+\\");
  await expect(app.sidebar).toBeHidden();

  await app.showPageActions();
  await app.page.getByRole("button", { name: "More page actions" }).click();
  await app.page
    .getByRole("menuitem", { name: "Reveal in sidebar", exact: true })
    .click();

  await expectRevealed(app, "Leaf");
  await expect
    .poll(() => app.row("Leaf").evaluate((row) => row.getAnimations().length))
    .toBeGreaterThan(0);
  await app.screenshot("revealed");

  await app.reload();
  await openLeaf(app);
  await scrollSidebar(app, 1e6);
  await expect(app.row("Mid")).toHaveAttribute("aria-expanded", "true");
});

test("Cmd+Shift+E and the command menu reveal the open page", async ({
  app,
}) => {
  await app.seed(files());
  await openLeaf(app);

  await app.page.keyboard.press("ControlOrMeta+Shift+E");
  await expectRevealed(app, "Leaf");

  await app.row("Mid").locator("[data-sub-pages-toggle]").click();
  await app.row("Zeta").locator("[data-sub-pages-toggle]").click();
  await expect(app.row("Leaf")).toBeHidden();

  await app.openMenu();
  await app.menu.getByRole("textbox").fill("Reveal in sidebar");
  await app.menu
    .getByRole("button", { name: /Reveal in sidebar/ })
    .first()
    .click();
  await expectRevealed(app, "Leaf");
});

test("with sync off, opening a page from elsewhere leaves the tree as it was", async ({
  app,
}) => {
  await app.seed(files());
  await openLeaf(app);
  await expectZetaCollapsed(app);
  await expect(app.row("Leaf")).toBeHidden();
});

test("Keep sidebar in sync reveals each page you open, but leaves a hidden sidebar hidden", async ({
  app,
}) => {
  await app.seed(files({ syncSidebar: true }));
  await openLeaf(app);
  await expectRevealed(app, "Leaf");

  await app.row("Mid").locator("[data-sub-pages-toggle]").click();
  await app.page.keyboard.press("ControlOrMeta+\\");
  await expect(app.sidebar).toBeHidden();

  await app.open("Zeta/Mid/Other");
  await expect(title(app)).toHaveText("Other");
  await expect(app.sidebar).toBeHidden();

  await app.page.keyboard.press("ControlOrMeta+\\");
  await expectRevealed(app, "Other");
  await app.screenshot("synced-after-showing");
});

test("the sync setting turns on from Settings and is saved with the workspace", async ({
  app,
}) => {
  await app.seed(files());
  await app.openSettings();
  const setting = app.page.getByRole("group", {
    name: "Keep sidebar in sync",
  });
  await expect(setting.getByRole("button", { name: "Off" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await setting.getByRole("button", { name: "On" }).click();
  await expect.poll(async () => (await app.settings()).syncSidebar).toBe(true);
  await app.screenshot("sync-setting");
  await app.closeSettings();

  await openLeaf(app);
  await expectRevealed(app, "Leaf");
});
