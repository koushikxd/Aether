import type { Locator } from "@playwright/test";
import { expect, SETTINGS, test, VAULT_KEY, type AetherApp } from "../app";
import type { FakeConflicts } from "../fake-merge";

// Worst-case data for the phone layout: what a real workspace and a real
// git host produce, at a small phone's width.

const SMALL_PHONE = { width: 320, height: 700 };

const LONG =
  "Quarterly planning notes for the Northwind Industries Holdings onboarding programme, revised";
const COMPOUND = "Benachrichtigungseinstellungenübersichtsseite";
const DEEP =
  "Work/Clients/Northwind Industries Holdings/Onboarding/2026 Q3/Kickoff meeting notes";
const ARABIC =
  "ملاحظات الاجتماع الأسبوعي لفريق الهندسة حول خطة الإطلاق في الربع الثالث";
const PAGE_URL =
  "https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved";
// No hyphen, so the browser finds nowhere to wrap it
const EMAIL = "bartholomew.fitzgerald@northwindindustriesholdings.example.com";
const AUTHOR = "Christopher Alexander Montgomery-Wiśniewska III";
const REMOTE =
  "https://git.northwind-industries-holdings.example.com/engineering/onboarding-handbook-and-meeting-notes.git";
const UNREACHABLE = `Could not reach ${REMOTE}: the connection timed out. Check your connection and try again.`;

const FILES = {
  [`${LONG}.md`]: `# ${LONG}\n\nSee ${PAGE_URL} for the agenda.\n`,
  [`${LONG}/${COMPOUND}.md`]: `# ${COMPOUND}\n\nChild`,
  [`${COMPOUND}.md`]: `# ${COMPOUND}\n\nSettings`,
  [`${COMPOUND}/Konto.md`]: "# Konto\n\nBalance",
  [`${DEEP}.md`]: "# Kickoff meeting notes\n\nAgenda",
  [`${ARABIC}.md`]: `# ${ARABIC}\n\nجدول الأعمال`,
  "王秀英的读书笔记.md": "# 王秀英的读书笔记\n\n第一章",
  "🦊 Fox den plans.md": "# 🦊 Fox den plans\n\nBurrows",
  "Đặng Thị Ngọc Hân.md": "# Đặng Thị Ngọc Hân\n\nHồ sơ",
  "Jo.md": "# Jo\n\nIntern",
  [SETTINGS]: JSON.stringify({ pinnedPageIds: [DEEP, LONG] }),
};

/** Boots on a clone, so sync runs and home shows its state. */
async function seedClone(app: AetherApp, files: Record<string, string>) {
  await app.page.addInitScript(
    (seed) => {
      window.aetherFakeConflicts = seed;
    },
    { files: [] } satisfies FakeConflicts,
  );
  await app.seed(files);
}

/** Waits for sheets and slides to finish, so screenshots show where things rest. */
async function settle(app: AetherApp) {
  await expect
    .poll(() => app.page.evaluate(() => document.getAnimations().length))
    .toBe(0);
}

/** Fails when `inner` reaches past the right edge of `outer`. */
async function expectInside(inner: Locator, outer: Locator) {
  const a = await inner.boundingBox();
  const b = await outer.boundingBox();
  if (!a || !b) throw new Error("Not laid out");
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width + 0.5);
}

/** Fails when the element's content is wider than its box. */
async function expectNoOverflow(element: Locator) {
  const { scroll, client } = await element.evaluate((el) => ({
    scroll: el.scrollWidth,
    client: el.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

/** Fails when the first letter of the element's text is cut off. */
async function expectStartShown(element: Locator) {
  const shown = await element.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const text = walker.nextNode();
    if (!text) return false;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 1);
    const letter = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return letter.left >= box.left - 0.5 && letter.right <= box.right + 0.5;
  });
  expect(shown).toBe(true);
}

/** Fails when the editor toolbar reads right to left: Undo before Close keyboard. */
async function expectToolbarLeftToRight(app: AetherApp) {
  const toolbar = app.page.getByRole("toolbar", { name: "Editor toolbar" });
  const undo = await toolbar
    .getByRole("button", { name: "Undo" })
    .boundingBox();
  const close = await toolbar
    .getByRole("button", { name: "Close keyboard" })
    .boundingBox();
  if (!undo || !close) throw new Error("Toolbar is not laid out");
  expect(close.x).toBeGreaterThan(undo.x);
}

test.beforeEach(async ({ app }) => {
  await app.page.setViewportSize(SMALL_PHONE);
  await app.page.emulateMedia({ reducedMotion: "reduce" });
});

test("a clone error with a long repository URL wraps inside the form", async ({
  app,
}) => {
  await app.bootWithoutWorkspace();
  await app.fail("git_clone_workspace", UNREACHABLE);
  const { page } = app;
  await page.getByLabel("Repository URL").fill(REMOTE);
  await page.getByLabel("Access token").fill("github_pat_secret");
  await page.getByLabel("Name", { exact: true }).fill(AUTHOR);
  await page.getByLabel("Email", { exact: true }).fill(EMAIL);
  await page.getByRole("button", { name: "Clone" }).tap();

  const alert = page.getByRole("alert");
  await expect(alert).toHaveText(UNREACHABLE);
  await expectNoOverflow(alert);
  await expectInside(alert, page.getByLabel("Repository URL"));
  await app.screenshot("clone-error-long-url");
});

test("a sync error with a long remote URL wraps inside its sheet", async ({
  app,
}) => {
  await seedClone(app, FILES);
  await expect(app.page.getByText(/^Synced \d/)).toBeVisible();
  await app.fail("git_sync", UNREACHABLE);
  await app.page.getByRole("button", { name: "Sync now" }).tap();
  await app.page.getByRole("button", { name: "Sync failed" }).tap();

  const sheet = app.page.getByRole("alertdialog", { name: "Sync failed" });
  await expect(sheet).toContainText(UNREACHABLE);
  await settle(app);
  await expectNoOverflow(sheet);
  await expectInside(sheet.getByText(UNREACHABLE), sheet);
  await app.screenshotThemes("sync-error-long-url");
});

test("a long commit author email wraps inside its Settings card", async ({
  app,
}) => {
  await seedClone(app, FILES);
  await app.setGitAccount({
    gitToken: "github_pat_old",
    gitAuthor: { name: AUTHOR, email: EMAIL },
  });
  await app.page.getByRole("button", { name: "Settings" }).tap();

  const row = app.page.getByRole("button", { name: /^Commit author/ });
  await expect(row).toContainText(EMAIL);
  await expectNoOverflow(row);
  await settle(app);
  await app.screenshot("settings-long-author");
});

test("a sub-page of a private page with a long name explains Make public inside the sheet", async ({
  app,
}) => {
  await app.seedVault({
    key: VAULT_KEY,
    unlocked: true,
    privateRoots: [COMPOUND],
  });
  await app.seed(FILES);
  await app.open(`${COMPOUND}/Konto`);
  await expect(app.editor.locator("h1").first()).toHaveText("Konto");
  await app.page.getByRole("button", { name: "More options" }).tap();

  const sheet = app.page.getByRole("dialog", { name: "Konto" });
  const makePublic = sheet.getByRole("button", { name: /^Make public/ });
  await expect(makePublic).toContainText(`${COMPOUND} is private`);
  await settle(app);
  await expectNoOverflow(sheet);
  await expectInside(makePublic.getByText(/is private/), sheet);
  await app.screenshot("page-actions-long-private-root");
});

test("a long right-to-left title cuts off its end, and does not turn the toolbar around", async ({
  app,
}) => {
  await app.seed({ ...FILES, [`Jo/${ARABIC}.md`]: `# ${ARABIC}\n\nفرعي` });
  const { page } = app;
  const row = page
    .getByRole("list", { name: "Pages", exact: true })
    .getByText(ARABIC, { exact: true });
  await expectStartShown(row);
  await app.screenshot("rtl-title-home");

  await page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: /^Jo/ })
    .tap();
  const chip = page
    .getByRole("list", { name: "Sub-pages" })
    .getByText(ARABIC, { exact: true });
  await expectStartShown(chip);
  await app.screenshot("rtl-title-sub-page-chip");

  // The editor's direction is auto, so the first text in it sets the
  // direction of the chips and the toolbar around it. Arabic titles there
  // must not turn the English page's toolbar around.
  await app.editor.getByText("Intern", { exact: true }).tap();
  const toolbar = page.getByRole("toolbar", { name: "Editor toolbar" });
  await expectToolbarLeftToRight(app);
  await toolbar
    .getByRole("button", { name: "Link to page", exact: true })
    .tap();
  await page.getByRole("searchbox", { name: "Link to page" }).fill("ملاحظات");
  const match = page
    .getByRole("menu", { name: "Pages to link" })
    .getByText(ARABIC)
    .first();
  await expectStartShown(match);
  await expectToolbarLeftToRight(app);
  await app.screenshot("rtl-title-link-to-page");
  await page.getByRole("searchbox", { name: "Link to page" }).press("Escape");

  await chip.tap();
  await expect(app.editor.locator("h1").first()).toHaveText(ARABIC);
  await expectStartShown(
    page.locator("[data-editor-header-start]").getByText(ARABIC),
  );
  await page.getByRole("button", { name: "More options" }).tap();
  const title = page.getByRole("dialog").getByRole("heading", { name: ARABIC });
  await settle(app);
  await expectStartShown(title);
  await app.screenshot("rtl-title-page-actions");
});
