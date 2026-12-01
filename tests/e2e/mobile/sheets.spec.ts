import { expect, test, VAULT_KEY, type AetherApp } from "../app";
import type { Locator } from "@playwright/test";

/** Waits for `sheet` to settle, then checks it spans the bottom edge, with a handle. */
async function expectBottomSheet(app: AetherApp, sheet: Locator) {
  await expect(sheet).toBeVisible();
  await expect
    .poll(() => app.page.evaluate(() => document.getAnimations().length))
    .toBe(0);
  const box = (await sheet.boundingBox())!;
  const viewport = app.page.viewportSize()!;
  expect(box.x).toBe(0);
  expect(box.width).toBe(viewport.width);
  expect(Math.round(box.y + box.height)).toBe(viewport.height);
  await expect(sheet.locator("[data-sheet-handle]")).toBeVisible();
}

async function openSettings(app: AetherApp) {
  await app.setGitAccount({
    gitToken: "github_pat_old",
    gitAuthor: { name: "Ada Lovelace", email: "ada@example.com" },
  });
  await app.page.getByRole("button", { name: "Settings" }).tap();
  await expect(
    app.page.getByRole("heading", { name: "Settings" }),
  ).toBeVisible();
}

test("the remove-workspace confirmation is a bottom sheet, and system Back closes it", async ({
  app,
}) => {
  await app.seed({ "Inbox.md": "# Inbox\n\nTo sort" });
  await openSettings(app);
  await app.page.getByRole("button", { name: /^Remove workspace/ }).tap();
  const sheet = app.page.getByRole("alertdialog", {
    name: "Remove this workspace?",
  });
  await expectBottomSheet(app, sheet);
  await app.screenshotThemes("remove-confirm");

  await expect.poll(() => app.pressBack()).toBe(true);
  await expect(sheet).toBeHidden();
  await expect(
    app.page.getByRole("heading", { name: "Settings" }),
  ).toBeVisible();
});

test("the key entry is a bottom sheet", async ({ app }) => {
  await app.seedVault({ key: VAULT_KEY, unlocked: false });
  await app.seed({ "Inbox.md": "# Inbox\n\nTo sort" });
  await openSettings(app);
  await app.page.getByRole("button", { name: /^Enter key/ }).tap();
  const sheet = app.page.getByRole("alertdialog", { name: "Enter key" });
  await expectBottomSheet(app, sheet);
  await app.screenshotThemes("vault-key-sheet");
});
