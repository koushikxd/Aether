import { expect, SETTINGS, test, type AetherApp } from "../app";

async function sortBy(app: AetherApp, list: string, choice: string) {
  await app.page.getByRole("button", { name: `Sort ${list}` }).tap();
  await app.page
    .getByRole("menuitemradio", { name: choice, exact: true })
    .tap();
  await expect(app.page.getByRole("menu")).toBeHidden();
}

test("home sorts pages and pinned pages from their headers, collapses them, and keeps both after a reload", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({ pinnedPageIds: ["Cherry", "Apple"] }),
    ".aether/created.tsv": "300\tApple\n100\tbanana\n200\tCherry\n",
    "banana.md": "# banana\n",
    "Apple.md": "# Apple\n",
    "Cherry.md": "# Cherry\n",
  });
  const pages = app.page.getByRole("list", { name: "Pages", exact: true });
  await expect(pages.getByRole("button", { name: "Cherry" })).toBeVisible();

  await sortBy(app, "pages", "Name");
  await expect
    .poll(() => pages.getByRole("button").allTextContents())
    .toEqual(["Apple", "banana", "Cherry"]);
  await sortBy(app, "pinned pages", "Name");
  const pinned = app.page.getByRole("list", { name: "Pinned", exact: true });
  await expect
    .poll(() => pinned.getByRole("button").allTextContents())
    .toEqual(["Apple", "Cherry"]);

  await app.page.getByRole("button", { name: "Pinned", exact: true }).tap();
  await expect(pinned).toBeHidden();

  await app.reload();
  await expect(pinned).toBeHidden();
  await expect
    .poll(() => pages.getByRole("button").allTextContents())
    .toEqual(["Apple", "banana", "Cherry"]);
});

test("search from home lists fuzzy title matches first, then pages that mention the words, and ranks the page picked for a query first", async ({
  app,
}) => {
  await app.seed({
    "Project roadmap.md": "# Project roadmap\n\nQ3 plans.\n",
    "Prototype review.md":
      "# Prototype review\n\nNotes on the roadmap draft.\n",
    "Grocery list.md": "# Grocery list\n\nMilk.\n",
  });
  const search = app.page.getByRole("searchbox", { name: "Search pages" });
  const results = app.page.getByRole("list", { name: "Search results" });

  await search.fill("prj rd");
  await expect
    .poll(() => results.getByRole("button").allTextContents())
    .toEqual([expect.stringContaining("Project roadmap")]);

  await search.fill("roadmap");
  await expect
    .poll(() => results.getByRole("button").allTextContents())
    .toEqual([
      expect.stringContaining("Project roadmap"),
      expect.stringContaining("Prototype review"),
    ]);

  await search.fill("pro");
  await expect
    .poll(() => results.getByRole("button").allTextContents())
    .toEqual([
      expect.stringContaining("Project roadmap"),
      expect.stringContaining("Prototype review"),
    ]);
  await results.getByRole("button").last().tap();
  await expect(app.editor.locator("h1").first()).toHaveText("Prototype review");
  await app.page.getByRole("button", { name: "Back" }).tap();

  await search.fill("");
  await search.fill("pro");
  await expect
    .poll(() => results.getByRole("button").allTextContents())
    .toEqual([
      expect.stringContaining("Prototype review"),
      expect.stringContaining("Project roadmap"),
    ]);
});
