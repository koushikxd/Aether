import { expect, test, VAULT_KEY, type AetherApp } from "../app";
import type { FakeConflicts } from "../fake-merge";

const FILES = {
  "Projects.md": "# Projects\n\nEverything I build",
  "Inbox.md": "# Inbox\n\nTo sort",
};

const title = (app: AetherApp) => app.editor.locator("h1").first();

async function openInbox(app: AetherApp) {
  await app.page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: /^Inbox/ })
    .tap();
  await expect(title(app)).toHaveText("Inbox");
}

/** Opens the page's overflow sheet and returns it. */
async function openActions(app: AetherApp) {
  await app.page.getByRole("button", { name: "More options" }).tap();
  const sheet = app.page.getByRole("dialog", { name: "Inbox" });
  await expect(sheet).toBeVisible();
  return sheet;
}

test("the app bar has only Back and the overflow button while sync is fine; its sheet pins, finds, and shows the markdown", async ({
  app,
}) => {
  // A clone, so home shows the sync status
  await app.page.addInitScript(
    (seed) => {
      window.aetherFakeConflicts = seed;
    },
    { files: [] } satisfies FakeConflicts,
  );
  await app.seed(FILES);
  await expect(app.page.getByText(/^Synced \d/)).toBeVisible();
  await openInbox(app);
  const { page } = app;
  const appBar = page.locator("[data-editor-header-start]").locator("..");
  const buttons = appBar.getByRole("button");
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toHaveAccessibleName("Back");
  await expect(buttons.last()).toHaveAccessibleName("More options");
  await expect(appBar.getByText(/^Synced \d/)).toHaveCount(0);
  await app.screenshotThemes("page");

  const sheet = await openActions(app);
  await app.screenshotThemes("page-actions");
  await sheet.getByRole("button", { name: "Pin" }).tap();
  await expect(sheet).toBeHidden();
  await expect
    .poll(async () => (await app.settings()).pinnedPageIds)
    .toEqual(["Inbox"]);
  await (await openActions(app)).getByRole("button", { name: "Unpin" }).tap();
  await expect
    .poll(async () => (await app.settings()).pinnedPageIds)
    .toEqual([]);

  await (
    await openActions(app)
  )
    .getByRole("button", { name: "Find in page" })
    .tap();
  await expect(page.getByPlaceholder("Find in page...")).toBeFocused();
  await page.getByPlaceholder("Find in page...").press("Escape");

  await (
    await openActions(app)
  )
    .getByRole("button", { name: "View Markdown source" })
    .tap();
  await expect(page.locator("textarea")).toHaveValue(/^# Inbox\n\nTo sort/);
  await (
    await openActions(app)
  )
    .getByRole("button", { name: "View formatted" })
    .tap();
  await expect(title(app)).toHaveText("Inbox");
});

test("the overflow sheet adds a sub-page, moves, and deletes the page", async ({
  app,
}) => {
  await app.seed(FILES);
  await openInbox(app);
  const { page } = app;

  await (
    await openActions(app)
  )
    .getByRole("button", { name: "New sub-page" })
    .tap();
  await expect.poll(() => app.file("Inbox/Untitled.md")).toBe("");
  await expect(title(app)).toHaveAccessibleName("Untitled");
  await page.getByRole("button", { name: "Back" }).tap();
  await expect(title(app)).toHaveText("Inbox");

  await (
    await openActions(app)
  )
    .getByRole("button", { name: "Move to..." })
    .tap();
  const picker = page.getByRole("alertdialog", { name: "Move to" });
  await app.screenshotThemes("move-picker");
  await picker.getByRole("button", { name: /^Projects/ }).tap();
  await expect.poll(() => app.file("Projects/Inbox.md")).toBeDefined();
  await expect(title(app)).toHaveText("Inbox");

  await (await openActions(app)).getByRole("button", { name: "Delete" }).tap();
  const confirm = page.getByRole("alertdialog");
  await app.screenshotThemes("delete-confirm");
  await confirm.getByRole("button", { name: "Delete" }).tap();
  await expect.poll(() => app.file("Projects/Inbox.md")).toBeUndefined();
  await expect(app.editor).toBeHidden();
});

test("the overflow sheet makes a page private and public", async ({ app }) => {
  await app.seedVault({ key: VAULT_KEY, unlocked: true });
  await app.seed(FILES);
  await openInbox(app);
  const { page } = app;

  await (
    await openActions(app)
  )
    .getByRole("button", { name: "Make private" })
    .tap();
  await (
    await openActions(app)
  )
    .getByRole("button", { name: "Make public" })
    .tap();
  const confirm = page.getByRole("alertdialog", {
    name: 'Make "Inbox" public?',
  });
  await confirm.getByRole("button", { name: "Make public" }).tap();
  await expect(
    (await openActions(app)).getByRole("button", { name: "Make private" }),
  ).toBeVisible();
});

test("system Back closes the sheet and stays on the page", async ({ app }) => {
  await app.seed(FILES);
  await openInbox(app);
  const sheet = await openActions(app);
  await expect.poll(() => app.pressBack()).toBe(true);
  await expect(sheet).toBeHidden();
  await expect(title(app)).toHaveText("Inbox");
});

test("the page title shows in the app bar once its heading scrolls away", async ({
  app,
}) => {
  const body = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join(
    "\n\n",
  );
  await app.seed({ "Long.md": `# Long\n\n${body}` });
  const { page } = app;
  await page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: /^Long/ })
    .tap();
  await expect(title(app)).toHaveText("Long");
  const barTitle = page.locator("[data-editor-header-start]").getByText("Long");
  await expect(barTitle).toBeHidden();

  const scroller = page.locator("[data-editor-scroll]");
  await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(barTitle).toBeVisible();
  await app.screenshotThemes("page-scrolled");
  await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(barTitle).toBeHidden();
});

test("a page changed elsewhere while it has unsaved edits asks in a sheet which version to keep", async ({
  app,
}) => {
  await app.seed(FILES);
  await openInbox(app);
  await app.typeAtEnd("To sort", " mine");
  await app.writeExternally("Inbox.md", "# Inbox\n\nSorted by the CLI\n");

  const sheet = app.page.getByRole("alertdialog", {
    name: "This page changed elsewhere",
  });
  await expect(sheet).toBeVisible();
  await app.screenshot("changed-elsewhere-sheet");
  await sheet.getByRole("button", { name: "Keep my edits" }).tap();

  await expect(sheet).toHaveCount(0);
  await expect.poll(() => app.file("Inbox.md")).toBe("# Inbox\n\nTo sort mine");
});
