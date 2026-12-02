import { expect, SETTINGS, test, type AetherApp } from "../app";
import type { FakeConflicts } from "../fake-merge";

const FILES = {
  "Projects.md": "# Projects\n\nEverything I build",
  "Projects/Aether.md": "# Aether\n\nThe notes app",
  "Inbox.md": "# Inbox\n\nTo sort",
  [SETTINGS]: JSON.stringify({ pinnedPageIds: ["Projects/Aether"] }),
};

/** Boots on a clone of https://github.com/me/notes.git. */
async function seedClone(app: AetherApp) {
  await app.page.addInitScript(
    (seed) => {
      window.aetherFakeConflicts = seed;
    },
    { files: [] } satisfies FakeConflicts,
  );
  await app.seed(FILES);
}

test("the title is Aether, not the repository's name", async ({ app }) => {
  await seedClone(app);
  await expect(
    app.page.getByRole("heading", { level: 1, name: "Aether", exact: true }),
  ).toBeVisible();
  await expect(app.page.getByRole("heading", { name: "notes" })).toHaveCount(0);
  await expect(
    app.page.getByRole("button", { name: "Sync now" }),
  ).toBeVisible();
  await app.screenshotThemes("home");
});

test("without a remote the title is Aether", async ({ app }) => {
  await app.seed(FILES);
  await expect(
    app.page.getByRole("heading", { level: 1, name: "Aether", exact: true }),
  ).toBeVisible();
  // Not the clone's folder name
  await expect(
    app.page.getByRole("heading", { name: "workspace" }),
  ).toHaveCount(0);
});

test("search and New page share a bar at the bottom, which rides above the keyboard", async ({
  app,
}) => {
  // The phone's keyboard shrinks the visual viewport and leaves the layout
  // viewport alone; a stand-in visualViewport plays the keyboard here.
  await app.page.addInitScript(() => {
    const fake = Object.assign(new EventTarget(), {
      height: window.innerHeight,
      width: window.innerWidth,
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
    });
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: fake,
    });
  });
  await app.seed(FILES);
  const { page } = app;
  const search = page.getByRole("searchbox", { name: "Search pages" });
  const fab = page.getByRole("button", { name: "New page", exact: true });
  const middle = async (locator: typeof search) => {
    const box = (await locator.boundingBox())!;
    return box.y + box.height / 2;
  };
  const viewport = page.viewportSize()!;
  expect(await middle(search)).toBeGreaterThan(viewport.height - 60);
  expect(await middle(search)).toBe(await middle(fab));
  await app.screenshotThemes("bottom-bar");

  await search.tap();
  await page.evaluate(() => {
    const visual = window.visualViewport;
    if (!visual) throw new Error("no visualViewport");
    Object.assign(visual, { height: 500 });
    visual.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(async () => (await search.boundingBox())!.y)
    .toBeLessThan(500 - 48);
  expect(await middle(search)).toBeGreaterThan(500 - 60);
  expect(await middle(search)).toBe(await middle(fab));
  await app.screenshot("bottom-bar-keyboard");
});

test("the New page button floats bottom-right and creates a page", async ({
  app,
}) => {
  await app.seed(FILES);
  const { page } = app;
  const fab = page.getByRole("button", { name: "New page", exact: true });
  const box = (await fab.boundingBox())!;
  const viewport = page.viewportSize()!;
  // Clear of the edges by a margin, in the thumb's corner
  expect(box.x + box.width).toBeGreaterThan(viewport.width - 40);
  expect(box.x + box.width).toBeLessThan(viewport.width);
  expect(box.y + box.height).toBeGreaterThan(viewport.height - 40);
  expect(box.y + box.height).toBeLessThan(viewport.height);
  expect(box.height).toBeGreaterThanOrEqual(56);

  await fab.tap();
  await expect.poll(() => app.file("Untitled.md")).toBe("");
  await expect(app.editor.locator("h1")).toHaveAccessibleName("Untitled");
  await app.screenshot("new-page");
});

test("rows are full width, at least 48 px tall, under section headers", async ({
  app,
}) => {
  await app.seed(FILES);
  const { page } = app;
  await expect(page.getByRole("heading", { name: "Pinned" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pages" })).toBeVisible();
  const row = page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: /^Inbox/ });
  const box = (await row.boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBe(page.viewportSize()!.width);
  expect(box.height).toBeGreaterThanOrEqual(48);
});
