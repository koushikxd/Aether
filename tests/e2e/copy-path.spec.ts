import { expect, test } from "./app";

// The fake workspace is rooted at /fake/workspace.
test("Copy file path in the sidebar copies the absolute path", async ({
  app,
}) => {
  await app.seed({
    "Projects/Plan.md": "# Plan\n\nBody\n",
    "Projects.md": "# Projects\n",
  });

  await app.rowMenu("Projects", "Copy file path");
  await expect.poll(() => app.clipboard()).toBe("/fake/workspace/Projects.md");
  await expect(app.page.getByText("File path copied")).toBeVisible();

  await app.screenshot("copy-path-sidebar");
});
