import { expect, test, type AetherApp } from "./app";

const FILES = {
  "Road map.md": "# Road map\n\nShip it.\n",
  "Work.md": "# Work\n\nIntro\n\n- Read the [plan](Road%20map.md) today\n",
  "Work/Ideas.md": "# Ideas\n\nAfter [[road map]] lands.\n",
  "Loose.md": "# Loose\n\nNo links.\n",
};

const button = (app: AetherApp) =>
  app.page.getByRole("button", { name: /^\d+ backlinks?$/ });

const rows = (app: AetherApp) => app.page.getByRole("menuitem");

const title = (app: AetherApp) => app.editor.locator("h1").first();

async function openPage(app: AetherApp, id: string) {
  await app.open(id);
  await expect(title(app)).toHaveText(id);
}

test("the page bar counts the pages that link here and lists each with its line", async ({
  app,
}) => {
  await app.seed(FILES);
  await openPage(app, "Road map");
  await expect(button(app)).toHaveText("2 backlinks");

  await button(app).click();
  await expect(rows(app)).toHaveText([
    /^Ideas\s*After road map lands\.$/,
    /^Work\s*Read the plan today$/,
  ]);

  await rows(app).filter({ hasText: "Ideas" }).click();
  await expect(title(app)).toHaveText("Ideas");
  await expect(app.page.getByRole("tab")).toHaveCount(1);
  await expect(button(app)).toHaveCount(0);
});

test("Cmd+click on a backlink opens it in a new tab", async ({ app }) => {
  await app.seed(FILES);
  await openPage(app, "Road map");
  await button(app).click();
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
  await expect(button(app)).toHaveText("2 backlinks");

  await app.writeExternally("Loose.md", "# Loose\n\n[[Road map]]\n\nEnd\n");
  await expect(button(app)).toHaveText("3 backlinks");

  await app.rowMenu("Work", "Delete");
  await app.page.getByRole("button", { name: "Delete" }).click();
  await expect(button(app)).toHaveText("1 backlink");

  await app.writeExternally("Loose.md", "# Loose\n\nEnd\n");
  await expect(button(app)).toHaveCount(0);

  await openPage(app, "Loose");
  await app.typeAtEnd("End", " [map](Road%20map.md)");
  await openPage(app, "Road map");
  await expect(button(app)).toHaveText("1 backlink");
});

test("in a narrow window the breadcrumbs shorten instead of running under the backlinks button", async ({
  app,
}) => {
  const deep =
    "Projects for this year/Homepage copy/Second draft/Headline ideas";
  await app.page.setViewportSize({ width: 760, height: 480 });
  await app.seed({
    [`${deep}.md`]: "# Headline ideas\n\nSome ideas.\n",
    "Home.md": `# Home\n\n[ideas](${encodeURI(deep)}.md)\n`,
  });
  await app.open(deep);
  await expect(button(app)).toHaveText("1 backlink");

  const last = app.page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button", { name: "Headline ideas" });
  const crumb = await last.boundingBox();
  const backlinks = await button(app).boundingBox();
  if (!crumb || !backlinks) throw new Error("the page bar is not on screen");
  expect(crumb.x + crumb.width).toBeLessThanOrEqual(backlinks.x);
});
