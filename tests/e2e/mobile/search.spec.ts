import { expect, test } from "../app";

test("search from home finds a sub-page by its text and opens it", async ({
  app,
}) => {
  await app.seed({
    "Projects.md": "# Projects\n\nEverything I build",
    "Projects/Aether.md": "# Aether\n\nThe notes app, now on a phone",
    "Inbox.md": "# Inbox\n\nTo sort",
  });
  const { page } = app;

  await page.getByRole("searchbox", { name: "Search pages" }).fill("phone");
  const results = page.getByRole("list", { name: "Search results" });
  await expect(results.getByRole("button")).toHaveCount(1);
  await expect(results.getByRole("button")).toContainText("Aether");
  await expect(results.getByRole("button")).toContainText(
    "The notes app, now on a phone",
  );
  await expect(
    page.getByRole("list", { name: "Pages", exact: true }),
  ).toBeHidden();
  await app.screenshot("search-results");

  await results.getByRole("button").tap();
  await expect(app.editor.locator("h1").first()).toHaveText("Aether");
  await app.screenshot("search-opened");
});

test("a search with no match says so", async ({ app }) => {
  await app.seed({ "Inbox.md": "# Inbox\n\nTo sort" });
  await app.page
    .getByRole("searchbox", { name: "Search pages" })
    .fill("nothing like this");
  await expect(
    app.page.getByText('No pages match "nothing like this".'),
  ).toBeVisible();
  await app.screenshot("search-empty");
});
