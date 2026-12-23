import { expect, test, type AetherApp } from "./app";

function menuPages(app: AetherApp) {
  return app.menu
    .locator("[data-menu-page]")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-menu-page")),
    );
}

async function openAndType(app: AetherApp, query: string) {
  await app.openMenu();
  await app.page.keyboard.type(query);
}

test("one list holds title matches, then pages whose text has the words, with the matching line", async ({
  app,
}) => {
  await app.seed({
    "Project roadmap.md": "# Project roadmap\n\nQ3 plans.\n",
    "Prototype review.md":
      "# Prototype review\n\nNotes on the roadmap draft.\n",
    "Grocery list.md": "# Grocery list\n\nMilk.\n",
  });

  await openAndType(app, "roadmap");
  await expect
    .poll(() => menuPages(app))
    .toEqual(["Project roadmap", "Prototype review"]);
  await expect(app.menu).toContainText("Search results (2)");
  await expect(app.menu).toContainText("Notes on the roadmap draft.");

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

test("Clear search history in Settings forgets which page was picked for a query", async ({
  app,
}) => {
  await app.seed({
    "Daily notes.md": "# Daily notes\n",
    "Dinner notes.md": "# Dinner notes\n",
  });
  await openAndType(app, "dn");
  await app.menu
    .locator("[data-menu-page='Dinner notes']")
    .getByRole("button")
    .click();
  await openAndType(app, "dn");
  await expect.poll(async () => (await menuPages(app))[0]).toBe("Dinner notes");
  await app.page.keyboard.press("Escape");

  await app.openSettings();
  await app.page.getByRole("button", { name: "Clear search history" }).click();
  await expect(app.page.getByText("Search history cleared.")).toBeVisible();
  await app.closeSettings();

  await openAndType(app, "dn");
  await expect.poll(async () => (await menuPages(app))[0]).toBe("Daily notes");
});

test("while the menu looks up a new query, Enter cannot open the last query's pages", async ({
  app,
}) => {
  await app.seed({ "Alpha.md": "# Alpha\n", "Beta.md": "# Beta\n" });

  await openAndType(app, "alpha");
  await expect.poll(() => menuPages(app)).toEqual(["Alpha"]);

  await app.hold("find_pages");
  await app.page.keyboard.press("ControlOrMeta+a");
  await app.page.keyboard.type("zzzz");
  await app.page.keyboard.press("Enter");
  await expect(app.menu).toBeVisible();
  await app.release("find_pages");
  await expect(app.menu).toContainText('No results for "zzzz".');
  await expect(app.editor).toBeHidden();
});

test("the page under the arrow keys or the pointer is previewed beside the list", async ({
  app,
}) => {
  await app.seed({
    "Japan.md": "# Japan\n\n- Hitachi seaside park\n",
    "Visit/Kyoto.md": "# Kyoto\n\nA temple in Japan.\n",
  });
  const preview = app.menu.locator("[data-page-preview]");

  await openAndType(app, "japan");
  await expect(preview).toContainText("Hitachi seaside park");

  await app.page.keyboard.press("ArrowDown");
  await expect(preview).toContainText("A temple in Japan.");
  await expect(preview).toContainText("Visit");

  const row = await app.menu.locator("[data-menu-page='Japan']").boundingBox();
  if (!row) throw new Error("Japan is not in the menu");
  await app.page.mouse.move(row.x + 20, row.y + 10);
  await app.page.mouse.move(row.x + 40, row.y + 12);
  await expect(preview).toContainText("Hitachi seaside park");
  await app.page.keyboard.press("Enter");
  await expect(app.editor.locator("h1")).toHaveText("Japan");
});

test("a command the words begin comes first, any other command comes after the pages", async ({
  app,
}) => {
  await app.seed({ "Settings ideas.md": "# Settings ideas\n\nSync.\n" });
  const first = app.menu.getByRole("button").first();

  await openAndType(app, "settings");
  await expect(app.menu.locator("[data-menu-page]")).toHaveCount(1);
  await expect(first).not.toContainText("Settings ideas");

  await app.page.keyboard.press("ControlOrMeta+a");
  await app.page.keyboard.type("folder");
  await expect(first).toContainText("Open workspace folder");

  await app.page.keyboard.press("ControlOrMeta+a");
  await app.page.keyboard.type("ettings");
  await expect(first).toContainText("Settings ideas");
});
