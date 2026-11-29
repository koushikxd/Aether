import { expect, test } from "./app";

const PAGES = {
  "Welcome.md": "# Welcome\n\nHello",
  "Ideas.md": "# Ideas\n",
  "Work.md": "# Work\n",
  "Work/Plan.md": "# Plan\n",
};

test("new page and search sit in the title bar above the tree", async ({
  app,
}) => {
  await app.seed(PAGES);
  const newPage = app.sidebar.getByRole("button", { name: /^New page/ });
  const search = app.sidebar.getByRole("button", { name: /^Search/ });
  // Both sit in the title bar row, above the first page
  const firstRow = await app.row("Welcome").boundingBox();
  for (const button of [newPage, search]) {
    const box = await button.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(firstRow!.y);
  }
  await app.screenshot("sidebar");

  await search.click();
  await expect(app.menu.getByRole("textbox")).toHaveAttribute(
    "placeholder",
    "Search page contents...",
  );
});

test("home lists recent pages and opens one on click", async ({ app }) => {
  await app.seed(PAGES);
  const home = app.page.locator("[data-home]");
  await expect(home.getByRole("button", { name: /^New page/ })).toBeVisible();
  await expect(home.getByRole("button", { name: /^Search/ })).toBeVisible();
  const recent = home.getByRole("list", { name: "Recent pages" });
  await expect(recent.getByRole("listitem")).toHaveCount(4);
  await app.screenshot("home-light");
  await app.page.emulateMedia({ colorScheme: "dark" });
  // Colors transition on a theme change
  await expect
    .poll(() => app.page.evaluate(() => document.getAnimations().length))
    .toBe(0);
  await app.screenshot("home-dark");

  await recent.getByRole("button", { name: /^Plan/ }).click();
  await expect(home).toHaveCount(0);
  await expect(app.page.getByRole("heading", { name: "Plan" })).toBeVisible();
});

test("home new page button creates a page and opens it", async ({ app }) => {
  await app.seed(PAGES);
  await app.page
    .locator("[data-home]")
    .getByRole("button", { name: /^New page/ })
    .click();
  await expect.poll(() => app.file("Untitled.md")).toBe("");
  await expect(app.page.locator("[data-home]")).toHaveCount(0);
  await expect(app.editor.locator("h1")).toHaveAccessibleName("Untitled");
});
