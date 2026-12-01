import { expect, test } from "./app";

// The fake workspace is rooted at /fake/workspace.
const FILES = {
  "Projects/Plan.md": "# Plan\n\nBody\n",
  "Projects.md": "# Projects\n",
  // A page without its own file: a folder of sub-pages
  "Trips/Rome.md": "# Rome\n",
};

test("Copy file path in the sidebar copies the absolute path, a folder for a page without a file", async ({
  app,
}) => {
  await app.seed(FILES);

  await app.rowMenu("Projects", "Copy file path");
  await expect.poll(() => app.clipboard()).toBe("/fake/workspace/Projects.md");
  await expect(app.page.getByText("Copied file path")).toBeVisible();

  await app.rowMenu("Trips", "Copy file path");
  await expect.poll(() => app.clipboard()).toBe("/fake/workspace/Trips");
  await app.screenshot("copy-path-sidebar");
});

test("the info panel copies the same absolute path as the sidebar", async ({
  app,
}) => {
  await app.seed(FILES);
  await app.open("Trips");
  await expect(app.editor).toContainText("Trips");

  await app.showPageActions();
  await app.page.getByRole("button", { name: "Page info" }).click();
  const path = app.page.getByRole("menuitem", { name: "Trips" });
  await expect(path).toBeVisible();
  await app.screenshot("copy-path-info-panel");
  await path.click();
  await expect.poll(() => app.clipboard()).toBe("/fake/workspace/Trips");
  await expect(app.page.getByText("Copied file path")).toBeVisible();
});
