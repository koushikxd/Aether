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

test("the title is the repository's name", async ({ app }) => {
  await seedClone(app);
  await expect(
    app.page.getByRole("heading", { level: 1, name: "notes", exact: true }),
  ).toBeVisible();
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

test("rows are full width, at least 56 px tall, under section headers", async ({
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
  expect(box.height).toBeGreaterThanOrEqual(56);
});
