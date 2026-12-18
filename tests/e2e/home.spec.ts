import { expect, test } from "./app";

const PAGES = {
  "Welcome.md": "# Welcome\n\nHello",
  "Ideas.md": "# Ideas\n",
  "Work.md": "# Work\n",
  "Work/Plan.md": "# Plan\n",
};

test("home lists recent pages and opens one on click", async ({ app }) => {
  await app.seed(PAGES);
  const home = app.page.locator("[data-home]");
  await expect(home.getByRole("button", { name: /^New page/ })).toBeVisible();
  await expect(home.getByRole("button", { name: /^Search/ })).toBeVisible();
  const recent = home.getByRole("list", { name: "Recent pages" });
  await expect(recent.getByRole("listitem")).toHaveCount(4);
  await app.page.emulateMedia({ colorScheme: "dark" });
  await expect
    .poll(() => app.page.evaluate(() => document.getAnimations().length))
    .toBe(0);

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
