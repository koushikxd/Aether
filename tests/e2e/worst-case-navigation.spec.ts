import type { Locator } from "@playwright/test";
import type { GitStatus } from "../../src/services/git";
import { expect, SETTINGS, test, type AetherApp } from "./app";

// Worst-case page titles a real workspace holds, for the sidebar, Home, the
// command menu, and the move and delete dialogs.
const LONG =
  "Q3 2026 Board Meeting Notes: Northwind Industries Holdings Acquisition Due Diligence";
const URL_TITLE =
  "https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved";
const UUID = "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f";
const ARABIC =
  "ملاحظات اجتماع مجلس الإدارة للربع الثالث ٢٠٢٦: العناية الواجبة لاستحواذ نورثويند";
const CJK = "第三季度董事会会议记录和收购尽职调查";
const EMOJI = "🦊 Fox sightings";
const ZWJ = "👩🏽‍💻 Priya's standup notes";
const GERMAN = "Benachrichtigungseinstellungen";
const NESTED = [
  "Company",
  "Engineering",
  "Platform",
  "Infrastructure",
  "Kubernetes",
  "Clusters",
  "Production EU West",
  "Incident Reviews",
  "2026-11-14 Database Failover Postmortem",
];
const DEEPEST = NESTED[NESTED.length - 1];
// A pasted tracking link: its query string has no place to break a line
const TRACKING_URL =
  "https://example.com/newsletter?utm_source=newsletter&utm_medium=email&utm_campaign=q3_2026_board_update_northwind_acquisition";

/** The file name the app gives a title, as sanitize_filename does. */
function fileName(title: string) {
  return title.replace(/[/\\:*?"<>|]/g, "-");
}

function worstCase(settings?: Record<string, unknown>) {
  const files: Record<string, string> = {};
  for (const title of [
    LONG,
    URL_TITLE,
    UUID,
    ARABIC,
    CJK,
    EMOJI,
    ZWJ,
    GERMAN,
    "Jo",
  ]) {
    files[`${fileName(title)}.md`] = `# ${title}\n\n${title} body.\n`;
  }
  let dir = "";
  for (const title of NESTED) {
    files[`${dir}${title}.md`] = `# ${title}\n\n${title} body.\n`;
    dir += `${title}/`;
  }
  if (settings) files[SETTINGS] = JSON.stringify(settings);
  return files;
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error(`${locator.toString()} is not laid out`);
  return found;
}

async function expectInside(inner: Locator, outer: Locator) {
  const a = await box(inner);
  const b = await box(outer);
  expect(a.x).toBeGreaterThanOrEqual(b.x);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width);
}

/** Waits for entry animations; ones that fill forwards stay listed once done. */
async function settled(app: AetherApp) {
  await expect
    .poll(() =>
      app.page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((animation) => animation.playState === "running").length,
      ),
    )
    .toBe(0);
}

/** Whether the first letter of `label`'s text is drawn inside its box. */
function startShows(label: Locator) {
  return label.evaluate((el) => {
    const text = el.firstChild;
    if (!text) return false;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 1);
    const letter = range.getBoundingClientRect();
    const bounds = el.getBoundingClientRect();
    return letter.left >= bounds.left - 1 && letter.right <= bounds.right + 1;
  });
}

/** Whether `locator`'s text runs past its own box. */
function overflows(locator: Locator) {
  return locator.evaluate((el) => el.scrollWidth > el.clientWidth);
}

test.beforeEach(async ({ app }) => {
  await app.page.setViewportSize({ width: 1080, height: 720 });
});

test("a pasted URL as a title keeps Delete page on the delete dialog", async ({
  app,
}) => {
  await app.seed(worstCase());
  await app.rowMenu(URL_TITLE, "Delete");

  const dialog = app.page.getByRole("alertdialog");
  const title = dialog.getByRole("heading");
  await expect(title).toHaveText(`Delete "${URL_TITLE}"?`);
  await settled(app);
  await expectInside(title, dialog);
  await expectInside(
    dialog.getByRole("button", { name: "Delete page" }),
    dialog,
  );
  await app.screenshotThemes("delete-dialog-url-title");
});

test("the selection bar keeps Done in the narrowest sidebar", async ({
  app,
}) => {
  await app.seed(worstCase({ sidebarWidthPx: 180 }));
  await app.rowMenu(LONG, "Select multiple");

  const bar = app.page.locator("[data-selection-bar]");
  await expect(bar).toContainText("1 selected");
  const settings = await box(
    app.page.getByRole("button", { name: /^Settings/ }),
  );
  for (const name of ["Move to...", "Delete", "Done"]) {
    const button = bar.getByRole("button", { name, exact: true });
    await expectInside(button, app.sidebar);
    const b = await box(button);
    const clearOfSettings =
      b.x + b.width <= settings.x || b.y + b.height <= settings.y;
    expect(clearOfSettings, `${name} sits under Settings`).toBe(true);
  }
  await app.screenshot("selection-bar-narrow-sidebar");
});

test("an emoji-first title shows its whole emoji as the command menu icon", async ({
  app,
}) => {
  await app.seed(worstCase());
  await app.openMenu();
  await app.page.keyboard.type("fox");

  // The icon's text, then the title
  await expect(
    app.menu.getByRole("button", { name: /Fox sightings/ }),
  ).toContainText(`🦊${EMOJI}`);
  await settled(app);
  await app.screenshot("command-menu-emoji-icon");
});

test("a long title keeps its command menu shortcut on one line", async ({
  app,
}) => {
  await app.page.setViewportSize({ width: 660, height: 720 });
  await app.seed(worstCase());
  await app.openMenu();
  await app.page.keyboard.type("Search pages");
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("Q3 2026 Board");

  const row = app.menu.getByRole("button", { name: /Q3 2026 Board Meeting/ });
  const badge = row.locator("kbd");
  const lineHeight = await badge.evaluate((el) =>
    parseFloat(getComputedStyle(el).lineHeight),
  );
  expect((await box(badge)).height).toBeLessThan(lineHeight * 2);
  await expectInside(badge, row);
  await settled(app);
  await app.screenshot("command-menu-long-title-shortcut");
});

test("a long pasted link wraps in the no-results lines", async ({ app }) => {
  await app.page.setViewportSize({ width: 660, height: 400 });
  await app.seed(worstCase());

  await app.openMenu();
  await app.page.keyboard.type(TRACKING_URL);
  const noResults = app.menu.getByText(/^No results for/);
  await expect(noResults).toBeVisible();
  expect(await overflows(noResults)).toBe(false);
  await settled(app);
  await app.screenshot("command-menu-no-results-link");
  await app.page.keyboard.press("Escape");

  await app.rowMenu("Jo", "Move to...");
  await app.page.keyboard.type(TRACKING_URL);
  const noMatch = app.page.getByText(/^No pages match/);
  await expect(noMatch).toBeVisible();
  expect(await overflows(noMatch)).toBe(false);
  await settled(app);
  await app.screenshot("move-picker-no-results-link");
});

test("the move picker fits a window at its minimum height", async ({ app }) => {
  await app.page.setViewportSize({ width: 660, height: 400 });
  await app.seed(worstCase());
  await app.rowMenu("Jo", "Move to...");

  const picker = app.page.locator("[data-move-picker]");
  await expect(picker.getByRole("textbox")).toBeFocused();
  await settled(app);
  const b = await box(picker);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.y + b.height).toBeLessThanOrEqual(400);
  // The last target scrolls into reach
  const last = picker.getByRole("button").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await app.screenshot("move-picker-minimum-height");
});

test("the welcome screen scrolls to its last line in the smallest window", async ({
  app,
}) => {
  await app.page.setViewportSize({ width: 600, height: 400 });
  await app.bootWithoutWorkspace();
  const hint = app.page.getByText("You can change it later in Settings.");
  await expect(hint).toBeVisible();
  await settled(app);

  // Scrolled the way the user does: a script can scroll a clipped box too
  await app.page.mouse.move(300, 200);
  await app.page.mouse.wheel(0, 400);
  await expect(hint).toBeInViewport({ ratio: 1 });
  await app.page.mouse.wheel(0, -400);
  await expect(
    app.page.getByRole("img", { name: "Stack of books" }),
  ).toBeInViewport({ ratio: 1 });
  await app.screenshot("welcome-smallest-window");
});

test("a sync count past 99 fits its badge", async ({ app }) => {
  const status: GitStatus = {
    isRepo: true,
    hasRemote: true,
    hasUpstream: true,
    remoteUrl: "git@github.example.com:northwind/notes.git",
    changedCount: 3,
    aheadCount: 312,
    behindCount: 1284,
    currentBranch: "main",
  };
  await app.answer({
    git_is_available: true,
    git_get_status: status,
    git_conflicts: [],
  });
  await app.seed(worstCase({ gitEnabled: true, sidebarWidthPx: 180 }));

  const sync = app.sidebar.getByRole("button", { name: "Sync" });
  await expect(sync).toHaveText("99+");
  await sync.hover();
  await expect(app.page.getByRole("tooltip")).toHaveText(
    "1,284 commits to pull, 312 commits to push",
  );
  await app.screenshot("footer-sync-count");
});

test("a right-to-left title shows its start when truncated", async ({
  app,
}) => {
  await app.seed(worstCase());
  const row = app.row(ARABIC).getByText(ARABIC, { exact: true });
  const recent = app.page
    .getByRole("list", { name: "Recent pages" })
    .getByText(ARABIC, { exact: true });
  await expect(recent).toBeVisible();

  expect(await overflows(row)).toBe(true);
  expect(await startShows(row)).toBe(true);
  expect(await overflows(recent)).toBe(true);
  expect(await startShows(recent)).toBe(true);
  await app.screenshot("rtl-title-truncated");
});

test("a truncated title shows in full on hover", async ({ app }) => {
  await app.seed(worstCase());
  await expect(app.row(LONG).getByTitle(LONG, { exact: true })).toBeVisible();
  await expect(
    app.page
      .getByRole("list", { name: "Recent pages" })
      .getByTitle(LONG, { exact: true }),
  ).toBeVisible();
  await app.screenshot("long-title-hover");
});

test("a dragged page shows its title on one line", async ({ app }) => {
  await app.seed(worstCase());
  const from = await box(app.row(LONG));
  const to = await box(app.row("Jo"));
  const { mouse } = app.page;
  await mouse.move(from.x + 40, from.y + from.height / 2);
  await mouse.down();
  await mouse.move(from.x + 40, from.y + from.height / 2 + 10, { steps: 3 });
  await mouse.move(to.x + 40, to.y + to.height / 2, { steps: 10 });

  // The tree row comes first in the DOM, the drag overlay last
  const overlay = app.sidebar.getByText(/^Q3 2026 Board Meeting Notes/).last();
  await expect(overlay).toHaveText(LONG);
  expect((await box(overlay)).height).toBeLessThanOrEqual(to.height);
  await app.screenshot("drag-long-title");
  await mouse.up();
});

test("the last page row clears the floating Settings button", async ({
  app,
}) => {
  await app.seed(worstCase());
  for (const title of NESTED.slice(0, -1)) await app.expand(title);
  await app.sidebar
    .locator("[data-page-list]")
    .evaluate((list) => list.parentElement?.scrollTo(0, 1e6));

  const last = await box(app.row(DEEPEST));
  const settings = await box(
    app.page.getByRole("button", { name: /^Settings/ }),
  );
  expect(last.y + last.height).toBeLessThanOrEqual(settings.y);
  await app.screenshot("last-row-above-settings");
});
