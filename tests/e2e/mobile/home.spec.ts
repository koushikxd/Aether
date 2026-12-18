import { expect, SETTINGS, test } from "../app";

const FILES = {
  "Projects.md": "# Projects\n\nEverything I build",
  "Projects/Aether.md": "# Aether\n\nThe notes app",
  "Inbox.md": "# Inbox\n\nTo sort",
  [SETTINGS]: JSON.stringify({ pinnedPageIds: ["Projects/Aether"] }),
};

test("search and New page share a bar at the bottom, which rides above the keyboard", async ({
  app,
}) => {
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
});

test("the New page button floats bottom-right and creates a page", async ({
  app,
}) => {
  await app.seed(FILES);
  const { page } = app;
  const fab = page.getByRole("button", { name: "New page", exact: true });
  const box = (await fab.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x + box.width).toBeGreaterThan(viewport.width - 40);
  expect(box.x + box.width).toBeLessThan(viewport.width);
  expect(box.y + box.height).toBeGreaterThan(viewport.height - 40);
  expect(box.y + box.height).toBeLessThan(viewport.height);
  expect(box.height).toBeGreaterThanOrEqual(56);

  await fab.tap();
  await expect.poll(() => app.file("Untitled.md")).toBe("");
  await expect(app.editor.locator("h1")).toHaveAccessibleName("Untitled");
});
