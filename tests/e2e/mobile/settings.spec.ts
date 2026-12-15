import { expect, test, VAULT_KEY, type AetherApp } from "../app";

const ADA = { name: "Ada Lovelace", email: "ada@example.com" };

async function openSettings(app: AetherApp) {
  await app.seed({ "Inbox.md": "# Inbox\n\nTo sort" });
  await app.setGitAccount({ gitToken: "github_pat_old", gitAuthor: ADA });
  await app.page.getByRole("button", { name: "Settings" }).tap();
  await expect(
    app.page.getByRole("heading", { name: "Settings" }),
  ).toBeVisible();
}

test("replaces and removes the token", async ({ app }) => {
  await openSettings(app);
  const { page } = app;
  await expect(page.getByText("A token is saved on this phone.")).toBeVisible();

  const row = page.getByRole("button", { name: /^Access token/ });
  await row.tap();
  const sheet = page.getByRole("dialog", { name: "Access token" });
  await sheet.getByLabel("New token").fill("github_pat_new");
  await sheet.getByRole("button", { name: "Save token" }).tap();
  await expect
    .poll(async () => (await app.gitAccount()).gitToken)
    .toBe("github_pat_new");
  await expect(sheet).toBeHidden();

  const confirm = page.getByRole("alertdialog", {
    name: "Remove the access token?",
  });
  await row.tap();
  await sheet.getByRole("button", { name: "Remove token" }).tap();
  await expect(sheet).toBeHidden();
  await expect(confirm).toContainText(
    "Sync stops on this phone until you save a token again.",
  );
  await confirm.getByRole("button", { name: "Cancel" }).tap();
  await expect(confirm).toBeHidden();
  expect((await app.gitAccount()).gitToken).toBe("github_pat_new");

  await row.tap();
  await sheet.getByRole("button", { name: "Remove token" }).tap();
  await confirm.getByRole("button", { name: "Remove token" }).tap();
  await expect(confirm).toBeHidden();
  await expect(
    page.getByText("No token is saved.", { exact: false }),
  ).toBeVisible();
  expect((await app.gitAccount()).gitToken).toBeNull();
  await row.tap();
  await expect(sheet.getByRole("button", { name: "Remove token" })).toHaveCount(
    0,
  );
});

test("changes the commit author", async ({ app }) => {
  await openSettings(app);
  const { page } = app;
  await expect(page.getByText(`${ADA.name}, ${ADA.email}`)).toBeVisible();
  await page.getByRole("button", { name: /^Commit author/ }).tap();
  const sheet = page.getByRole("dialog", { name: "Commit author" });
  const name = sheet.getByLabel("Name", { exact: true });
  const email = sheet.getByLabel("Email", { exact: true });
  await expect(name).toHaveValue(ADA.name);
  await expect(email).toHaveValue(ADA.email);

  await name.fill("Grace Hopper");
  await email.fill("grace@example.com");
  await sheet.getByRole("button", { name: "Save author" }).tap();
  await expect
    .poll(async () => (await app.gitAccount()).gitAuthor)
    .toEqual({
      name: "Grace Hopper",
      email: "grace@example.com",
    });
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Grace Hopper, grace@example.com")).toBeVisible();
});

const UNPUSHED =
  "This workspace has changes your repository does not have yet. Sync, then remove it.";

test("remove workspace shows the refusal and keeps the workspace", async ({
  app,
}) => {
  await openSettings(app);
  const { page } = app;
  await app.fail("remove_workspace", UNPUSHED);

  await page.getByRole("button", { name: "Remove workspace" }).tap();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove workspace" })
    .tap();

  await expect(page.getByText(UNPUSHED)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("remove workspace goes back to the clone screen", async ({ app }) => {
  await openSettings(app);
  const { page } = app;

  await page.getByRole("button", { name: "Remove workspace" }).tap();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove workspace" })
    .tap();

  await expect(
    page.getByRole("heading", { name: "Clone your workspace" }),
  ).toBeVisible();
});

test("system Back leaves settings for home", async ({ app }) => {
  await openSettings(app);
  await expect.poll(() => app.pressBack()).toBe(true);
  await expect(
    app.page.getByRole("list", { name: "Pages", exact: true }),
  ).toBeVisible();
});

test("private pages take the key here, as on desktop", async ({ app }) => {
  await app.seedVault({ key: VAULT_KEY, unlocked: false });
  await openSettings(app);
  const { page } = app;
  await expect(page.getByText(/Right-click/)).toHaveCount(0);
  await expect(page.getByText(/select the three dots/)).toBeVisible();
  await page.getByRole("button", { name: "Enter key" }).tap();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Key").fill(VAULT_KEY);
  await dialog.getByRole("button", { name: "Unlock" }).tap();
  await expect(page.getByRole("button", { name: "Show key" })).toBeVisible();
});

test("Theme picks the soft-black dark theme on the phone, and saves it as desktop does", async ({
  app,
}) => {
  await app.page.emulateMedia({ colorScheme: "light" });
  await openSettings(app);
  const { page } = app;
  const html = page.locator("html");
  const theme = page.getByRole("group", { name: "Theme" });
  await expect(theme.getByRole("radio")).toHaveCount(3);
  for (const name of ["System", "Light", "Dark"]) {
    await expect(theme.getByRole("radio", { name })).toBeAttached();
  }
  await expect(theme.getByRole("radio", { name: "System" })).toBeChecked();
  await expect(html).not.toHaveClass(/\bdark\b/);

  await theme.getByText("Dark", { exact: true }).tap();
  await expect(theme.getByRole("radio", { name: "Dark" })).toBeChecked();
  await expect(html).toHaveClass(/\bdark\b/);
  await expect
    .poll(() =>
      page
        .locator("[data-mobile-shell]")
        .locator("..")
        .evaluate((shell) => {
          const channels =
            getComputedStyle(shell).backgroundColor.match(/\d+/g);
          return Math.max(...(channels ?? ["255"]).slice(0, 3).map(Number));
        }),
    )
    .toBeLessThan(64);
  await expect
    .poll(async () => (await app.settings()).theme)
    .toEqual({
      mode: "dark",
    });
  await expect
    .poll(() => page.evaluate(() => document.getAnimations().length))
    .toBe(0);

  await theme.getByText("System", { exact: true }).tap();
  await expect(html).not.toHaveClass(/\bdark\b/);
});

test("a deleted page can be restored or deleted forever from Archive", async ({
  app,
}) => {
  await app.seed({ "Inbox.md": "# Inbox\n\nTo sort" });
  const { page } = app;
  const row = page.getByRole("button", { name: /^Inbox/ });
  const sheet = page.getByRole("dialog", { name: "Inbox" });
  const deleteInbox = async () => {
    await row.tap();
    await page.getByRole("button", { name: "More options" }).tap();
    await page
      .getByRole("dialog", { name: "Inbox" })
      .getByRole("button", { name: "Delete" })
      .tap();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete page" })
      .tap();
    await expect.poll(() => app.fileList()).toEqual([]);
    await page.getByRole("button", { name: "Settings" }).tap();
    await expect(row).toContainText("Deletes in 7 days");
  };

  await deleteInbox();
  await row.tap();
  await sheet.getByRole("button", { name: "Restore" }).tap();
  await expect.poll(() => app.fileList()).toEqual(["Inbox.md"]);
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Back" }).tap();

  await deleteInbox();
  await row.tap();
  await sheet.getByRole("button", { name: "Delete forever" }).tap();
  await page
    .getByRole("alertdialog", { name: 'Delete "Inbox" forever?' })
    .getByRole("button", { name: "Delete forever" })
    .tap();
  await expect(row).toHaveCount(0);
  await expect(page.getByText("The archive is empty.")).toBeVisible();
  expect(await app.fileList()).toEqual([]);
});
