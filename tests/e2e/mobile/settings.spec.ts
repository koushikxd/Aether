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

  await page.getByLabel("New token").fill("github_pat_new");
  await page.getByRole("button", { name: "Save token" }).tap();
  await expect
    .poll(async () => (await app.gitAccount()).gitToken)
    .toBe("github_pat_new");
  await expect(page.getByLabel("New token")).toHaveValue("");
  await app.screenshot("token-replaced");

  await page.getByRole("button", { name: "Remove token" }).tap();
  await expect(
    page.getByText("No token is saved.", { exact: false }),
  ).toBeVisible();
  expect((await app.gitAccount()).gitToken).toBeNull();
  await expect(page.getByRole("button", { name: "Remove token" })).toHaveCount(
    0,
  );
  await app.screenshot("token-removed");
});

test("changes the commit author", async ({ app }) => {
  await openSettings(app);
  const { page } = app;
  const name = page.getByLabel("Name", { exact: true });
  const email = page.getByLabel("Email", { exact: true });
  await expect(name).toHaveValue(ADA.name);
  await expect(email).toHaveValue(ADA.email);

  await name.fill("Grace Hopper");
  await email.fill("grace@example.com");
  await page.getByRole("button", { name: "Save author" }).tap();
  await expect
    .poll(async () => (await app.gitAccount()).gitAuthor)
    .toEqual({
      name: "Grace Hopper",
      email: "grace@example.com",
    });
  await app.screenshot("author-saved");
});

const UNPUSHED =
  "This workspace has changes that are not pushed yet. Sync, then remove it.";

test("remove workspace shows the refusal and keeps the workspace", async ({
  app,
}) => {
  await openSettings(app);
  const { page } = app;
  await app.fail("remove_workspace", UNPUSHED);

  await page.getByRole("button", { name: "Remove workspace" }).tap();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove" })
    .tap();

  await expect(page.getByText(UNPUSHED)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await app.screenshot("remove-refused");
});

test("remove workspace goes back to the clone screen", async ({ app }) => {
  await openSettings(app);
  const { page } = app;

  await page.getByRole("button", { name: "Remove workspace" }).tap();
  await app.screenshot("remove-confirm");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove" })
    .tap();

  await expect(
    page.getByRole("heading", { name: "Clone your workspace" }),
  ).toBeVisible();
  await app.screenshot("removed");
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
  await page.getByRole("button", { name: "Enter key" }).tap();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Key").fill(VAULT_KEY);
  await app.screenshot("vault-key");
  await dialog.getByRole("button", { name: "Unlock" }).tap();
  await expect(page.getByRole("button", { name: "Show key" })).toBeVisible();
});
