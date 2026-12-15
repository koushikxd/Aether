import { expect, test, type AetherApp } from "./app";

const FILES = {
  "Road map.md": "# Road map\n\nShip it.\n",
  "Work.md": "# Work\n\nIntro\n\n- Read the [plan](Road%20map.md) today\n",
  "Work/Ideas.md": "# Ideas\n\nAfter [[road map]] lands.\n",
  "Loose.md": "# Loose\n\nNo links.\n",
};

const item = (app: AetherApp) =>
  app.page.getByRole("menuitem", { name: /^\d+ backlinks?$/ });

const list = (app: AetherApp) =>
  app.page.getByRole("menu", { name: /^\d+ backlinks?$/ });

const rows = (app: AetherApp) => list(app).getByRole("menuitem");

const title = (app: AetherApp) => app.editor.locator("h1").first();

async function openPage(app: AetherApp, id: string) {
  await app.open(id);
  await expect(title(app)).toHaveText(id);
}

async function openPageMenu(app: AetherApp) {
  await app.showPageActions();
  await app.page.getByRole("button", { name: "More page actions" }).click();
}

async function openList(app: AetherApp) {
  await item(app).click();
  await expect(list(app)).toHaveCSS("pointer-events", "auto");
  const box = await list(app).boundingBox();
  if (!box) throw new Error("the list of backlinks is not on screen");
  await app.page.mouse.move(box.x + box.width / 2, box.y + 20, { steps: 10 });
}

test("the page menu counts the pages that link here and lists each with its line", async ({
  app,
}) => {
  await app.seed(FILES);
  await openPage(app, "Road map");
  await openPageMenu(app);
  await expect(item(app)).toHaveText("2 backlinks");

  await openList(app);
  await expect(rows(app)).toHaveText([
    /^Ideas\s*After road map lands\.$/,
    /^Work\s*Read the plan today$/,
  ]);

  await rows(app).filter({ hasText: "Ideas" }).click();
  await expect(title(app)).toHaveText("Ideas");
  await expect(app.page.getByRole("tab")).toHaveCount(1);
  await expect(app.page.getByRole("menu")).toHaveCount(0);
});

test("Cmd+click on a backlink opens it in a new tab", async ({ app }) => {
  await app.seed(FILES);
  await openPage(app, "Road map");
  await openPageMenu(app);
  await openList(app);
  await rows(app)
    .filter({ hasText: "Work" })
    .click({ modifiers: ["ControlOrMeta"] });

  await expect(title(app)).toHaveText("Work");
  await expect(app.page.getByRole("tab")).toHaveCount(2);
});

test("backlinks follow outside edits, deletes, and a link typed in another page", async ({
  app,
}) => {
  await app.seed(FILES);
  await openPage(app, "Road map");
  await openPageMenu(app);
  await expect(item(app)).toHaveText("2 backlinks");
  await app.writeExternally("Loose.md", "# Loose\n\n[[Road map]]\n\nEnd\n");
  await expect(item(app)).toHaveText("3 backlinks");
  await app.page.keyboard.press("Escape");

  await app.rowMenu("Work", "Delete");
  await app.page.getByRole("button", { name: "Delete" }).click();
  await openPageMenu(app);
  await expect(item(app)).toHaveText("1 backlink");
  await app.writeExternally("Loose.md", "# Loose\n\nEnd\n");
  await expect(item(app)).toHaveCount(0);
  await app.page.keyboard.press("Escape");

  await openPage(app, "Loose");
  await app.typeAtEnd("End", " [map](Road%20map.md)");
  await openPage(app, "Road map");
  await openPageMenu(app);
  await expect(item(app)).toHaveText("1 backlink");
});
