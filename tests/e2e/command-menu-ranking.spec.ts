import { expect, test, type AetherApp } from "./app";

function menuPages(app: AetherApp, group = "Pages") {
  return app.menu
    .getByRole("region", { name: group })
    .locator("[data-menu-page]")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-menu-page")),
    );
}

async function openAndType(app: AetherApp, query: string) {
  await app.openMenu();
  await app.page.keyboard.type(query);
}

test("the menu lists title matches, then pages that mention the words under In page text", async ({
  app,
}) => {
  await app.seed({
    "Project roadmap.md": "# Project roadmap\n\nQ3 plans.\n",
    "Prototype review.md":
      "# Prototype review\n\nNotes on the roadmap draft.\n",
    "Grocery list.md": "# Grocery list\n\nMilk.\n",
  });

  await openAndType(app, "roadmap");
  await expect.poll(() => menuPages(app)).toEqual(["Project roadmap"]);
  await expect
    .poll(() => menuPages(app, "In page text"))
    .toEqual(["Prototype review"]);

  await app.page.keyboard.press("ArrowDown");
  await app.page.keyboard.press("Enter");
  await expect(app.editor.locator("h1")).toHaveText("Prototype review");
});

test("the page picked for a query ranks first the next time that query is typed", async ({
  app,
}) => {
  await app.seed({
    "Daily notes.md": "# Daily notes\n",
    "Design notes.md": "# Design notes\n",
    "Dinner notes.md": "# Dinner notes\n",
  });

  await openAndType(app, "dn");
  await expect.poll(async () => (await menuPages(app))[0]).toBe("Daily notes");
  await app.menu
    .locator("[data-menu-page='Dinner notes']")
    .getByRole("button")
    .click();
  await expect(app.editor.locator("h1")).toHaveText("Dinner notes");

  await openAndType(app, "dn");
  await expect.poll(async () => (await menuPages(app))[0]).toBe("Dinner notes");
});

test("with nothing typed, the menu lists the pages opened most, and Clear search history in Settings forgets them", async ({
  app,
}) => {
  await app.seed({
    "Often.md": "# Often\n",
    "Mid.md": "# Mid\n",
    "Rare.md": "# Rare\n",
    "Never.md": "# Never\n",
  });
  for (const title of ["Often", "Mid", "Often", "Mid", "Often", "Rare"]) {
    await app.openRow(title);
  }

  await app.openMenu();
  await expect.poll(() => menuPages(app)).toEqual(["Often", "Mid", "Rare"]);
  await app.page.keyboard.press("Escape");

  await app.openSettings();
  await app.page.getByRole("button", { name: "Clear search history" }).click();
  await expect(app.page.getByText("Search history cleared.")).toBeVisible();
  await app.closeSettings();

  await app.openMenu();
  await expect.poll(() => menuPages(app)).toEqual(["Rare", "Often", "Mid"]);
});

test("while the menu ranks a new query, the last query's pages are gone and Enter cannot open them", async ({
  app,
}) => {
  await app.seed({ "Alpha.md": "# Alpha\n", "Beta.md": "# Beta\n" });

  await openAndType(app, "alpha");
  await expect.poll(() => menuPages(app)).toEqual(["Alpha"]);

  await app.hold("rank_pages");
  await app.page.keyboard.press("ControlOrMeta+a");
  await app.page.keyboard.type("zzzz");
  await expect.poll(() => menuPages(app)).toEqual([]);

  await app.page.keyboard.press("Enter");
  await app.release("rank_pages");
  await expect(app.menu).toContainText('No results for "zzzz".');
  await expect(app.editor).toBeHidden();
});

test("Search pages ranks titles like the menu, then lists pages that mention the words", async ({
  app,
}) => {
  await app.seed({
    "Daily notes.md": "# Daily notes\n",
    "Design notes.md": "# Design notes\n",
    "Dinner notes.md": "# Dinner notes\n",
    "Grocery list.md": "# Grocery list\n\nBuy dn tape.\n",
  });
  const searchPages = async (query: string) => {
    await app.page.keyboard.press("ControlOrMeta+Shift+f");
    await app.page.keyboard.type(query);
  };

  await searchPages("dn");
  await expect.poll(async () => (await menuPages(app))[0]).toBe("Daily notes");
  await expect
    .poll(() => menuPages(app, "In page text"))
    .toEqual(["Grocery list"]);
  await app.menu
    .locator("[data-menu-page='Dinner notes']")
    .getByRole("button")
    .click();
  await expect(app.editor.locator("h1")).toHaveText("Dinner notes");

  await searchPages("dn");
  await expect.poll(async () => (await menuPages(app))[0]).toBe("Dinner notes");
});
