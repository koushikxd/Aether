import type { Locator } from "@playwright/test";
import { expect, test, type AetherApp } from "./app";

// Worst-case data for the editor's chrome: long titles, unbroken URLs and
// hashes, a long attachment name, non-Latin and RTL titles, 1,000+ matches.
// Each test failed before its fix. 641 px is the narrowest desktop layout;
// at 640 and below the app shows its phone layout.

const NARROWEST = { width: 641, height: 720 };
const DEFAULT = { width: 1080, height: 720 };

const TITLE =
  "Quarterly Infrastructure Migration Plan for the Northwind Industries Holdings Data Platform (Draft v12, revised after legal review)";
const URL =
  "https://example.com/workspaces/northwind-industries-holdings/projects/q3-infrastructure-migration/docs/9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f/revisions/4c3d8e2f1a0b9c8d7e6f9f8e7d6c5b4a?tab=comments&filter=unresolved&highlight=paragraph-12&utm_source=newsletter&utm_medium=email&utm_campaign=q3-launch-followup&ref=board-deck-final-revised-v12-approved-by-legal";
const HASH =
  "sha256:9f8e7d6c5b4a4c3d8e2f1a0b9c8d7e6f9f8e7d6c5b4a4c3d8e2f1a0b9c8d7e6f";
const CODE_LINE = `const migrationPlan = await infrastructureClient.createMigrationPlan({ sourceCluster: "eu-west-1-primary-postgres-cluster-2024", targetCluster: "eu-central-1-primary-postgres-cluster-2026", strategy: "blue-green-with-logical-replication", maxReplicationLagSeconds: 30, notify: ["bartholomew.fitzgerald@northwind-industries-holdings.example.com"] });`;
const FILE =
  "63045508-5336-4f9b-9612-6c04f9b251b2_Export-684eafe5-5920-4af9-b9b4-c2247c3b7519.pdf";
const RTL_TITLE = "نور الهدى عبد الرحمن: ملاحظات الاجتماع الأسبوعي";
const RTL_ID = RTL_TITLE.replace(":", "");

const BODY = [
  `# ${TITLE}`,
  "",
  `See ${URL} before the review.`,
  "",
  `## Build ${HASH}`,
  "",
  "| Link | Owner |",
  "| --- | --- |",
  `| ${URL} | Aleksandra Wiśniewska-Kowalczyk |`,
  "",
  "```typescript",
  CODE_LINE,
  "```",
  "",
  "```terraform",
  'resource "aws_db_instance" "primary" {}',
  "```",
  "",
  `[${FILE}](assets/${FILE})`,
  "",
  `> [!warning] Read the ${HASH} release notes before deploying to production`,
  "> Check the config",
  "",
  "End",
  "",
].join("\n");

const DEEP =
  "Engineering/Platform/Infrastructure/2026/Q3 Migration/Runbooks/Database failover for the eu-west-1 primary cluster";

function workspace(): Record<string, string> {
  const files: Record<string, string> = {
    [`${TITLE}.md`]: BODY,
    // 248.6 KB, a size of two words
    [`assets/${FILE}`]: "x".repeat(254_567),
    [`${DEEP}.md`]:
      "# Database failover for the eu-west-1 primary cluster\n\nPromote the replica in eu-central-1 once replication lag stays under 30 seconds.\n",
    "Benachrichtigungseinstellungen.md": "# Benachrichtigungseinstellungen\n",
    "王秀英的季度工作总结.md": "# 王秀英的季度工作总结\n",
    [`${RTL_ID}.md`]: `# ${RTL_TITLE}\n`,
    "🦊 Fox team retro notes.md": "# 🦊 Fox team retro notes\n",
  };
  for (let i = 1; i <= 8; i++) {
    const title = `Database failover rehearsal ${i} for the eu-west-1 primary cluster`;
    files[`${DEEP}/${title}.md`] = `# ${title}\n\n${URL}\n`;
  }
  return files;
}

async function openWorst(app: AetherApp, size = NARROWEST) {
  await app.page.setViewportSize(size);
  await app.seed(workspace());
  await app.open(TITLE);
  await expect(app.editor).toContainText("End");
}

/** Whether the `which` character of `el`'s text is drawn inside `el`'s box, not clipped. */
function charShown(el: Locator, which: "first" | "last") {
  return el.evaluate((node, end) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const texts: Node[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    const text = end === "first" ? texts[0] : texts[texts.length - 1];
    const at = end === "first" ? 0 : (text.textContent ?? "").length - 1;
    const range = document.createRange();
    range.setStart(text, at);
    range.setEnd(text, at + 1);
    const char = range.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    return char.left >= box.left - 0.5 && char.right <= box.right + 0.5;
  }, which);
}

test("a long URL in a table cell wraps inside the editor column", async ({
  app,
}) => {
  await openWorst(app);
  const wrapper = app.editor.locator(".tableWrapper");
  await wrapper.scrollIntoViewIfNeeded();
  const box = await wrapper.boundingBox();
  const owner = await app.editor
    .locator("th", { hasText: "Owner" })
    .boundingBox();
  if (!box || !owner) throw new Error("The table is not laid out");
  expect(owner.x + owner.width).toBeLessThanOrEqual(box.x + box.width);
  await app.screenshotThemes("table-long-url");
});

test("the link suggestion list opens upward at the bottom of the window", async ({
  app,
}) => {
  await openWorst(app);
  await app.typeAtEnd("End", " [[failover");
  const list = app.page.locator("[data-tippy-root]");
  await expect(list).toContainText("Database failover rehearsal 8");
  // Truncated titles can be read in full on hover
  await expect(
    list.getByTitle(
      "Database failover rehearsal 8 for the eu-west-1 primary cluster",
      { exact: true },
    ),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const box = await list.boundingBox();
      return box !== null && box.y >= 0 && box.y + box.height <= 720;
    })
    .toBe(true);
  await app.screenshot("wikilink-suggestions-at-bottom");
});

/** `word` 1,284 times. */
const repeated = (word: string) =>
  Array.from({ length: 1284 }, () => word).join(" ");

test("find counts and replaces all 1,284 matches", async ({ app }) => {
  await app.page.setViewportSize(DEFAULT);
  await app.seed({ "Matches.md": `# Matches\n\n${repeated("the")}\n\nTail\n` });
  await app.open("Matches");
  await app.caretAtEnd("Tail");
  await app.page.keyboard.press("ControlOrMeta+f");
  await app.page.getByPlaceholder("Find in page...").fill("the");
  await app.page.getByRole("button", { name: "Show replace" }).click();
  const toolbar = app.page.locator(".search-toolbar-container");
  await expect(toolbar).toContainText("1/500+");
  await app.screenshot("find-many-matches");

  await app.page.getByPlaceholder("Replace with...").fill("a");
  await app.page.getByRole("button", { name: "Replace all" }).click();
  await expect(toolbar).toContainText("0/0");
  await expect
    .poll(() => app.savedMarkdown("Matches"))
    .toBe(`# Matches\n\n${repeated("a")}\n\nTail`);
});

test("a code block in a language without syntax colors shows that language", async ({
  app,
}) => {
  await openWorst(app);
  const select = app.editor
    .locator(".code-block-wrapper", { hasText: "aws_db_instance" })
    .locator("select");
  await expect(select).toHaveValue("terraform");
  await expect(select.locator("option:checked")).toHaveText("terraform");
  await app.screenshot("code-block-unknown-language");
});

test("a long attachment name keeps its extension and size in view", async ({
  app,
}) => {
  await openWorst(app);
  const card = app.editor.locator("[data-file-card] button");
  await card.scrollIntoViewIfNeeded();
  await expect(card).toHaveAttribute("title", FILE);
  expect(await charShown(card.locator(".file-card-name"), "last")).toBe(true);
  const size = await card.getByText("248.6 KB").boundingBox();
  const name = await card.locator(".file-card-name").boundingBox();
  if (!size || !name) throw new Error("The card is not laid out");
  // On one line: no taller than the name beside it
  expect(size.height).toBeLessThanOrEqual(name.height);
  await app.screenshotThemes("file-card-long-name");
});

test("page info shows each date on one line", async ({ app }) => {
  // The widest English date: a two-digit day and hour
  await app.page.clock.install({ time: new Date(2026, 8, 30, 12, 59) });
  await app.page.setViewportSize(DEFAULT);
  await app.seed({ "Plan.md": "# Plan\n\nBody\n" });
  await app.open("Plan");
  await app.showPageActions();
  await app.page.getByRole("button", { name: "Page info" }).click();
  const menu = app.page.getByRole("menu");
  const modified = menu.locator('dt:text-is("Last modified") + dd');
  await expect(modified).toHaveText("Wed, Sep 30, 2026, 12:59 PM");
  const words = await menu.locator('dt:text-is("Words") + dd').boundingBox();
  const date = await modified.boundingBox();
  if (!words || !date) throw new Error("The panel is not laid out");
  expect(date.height).toBe(words.height);
  await app.screenshot("page-info-dates");
});

test("an RTL tab title shows its first words", async ({ app }) => {
  await app.page.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    [
      "aether:tabs:/fake/workspace",
      JSON.stringify({
        tabs: [
          { id: "a", pageId: TITLE },
          { id: "b", pageId: RTL_ID },
          { id: "c", pageId: "王秀英的季度工作总结" },
          { id: "d", pageId: "🦊 Fox team retro notes" },
        ],
        activeTabId: "a",
      }),
    ] as const,
  );
  await openWorst(app, DEFAULT);
  const tab = app.page
    .getByRole("tablist", { name: "Open pages" })
    .getByRole("tab", { name: RTL_TITLE });
  expect(await charShown(tab, "first")).toBe(true);
  await app.screenshot("tabs-rtl-title");
});

test("an AI reply keeps the underscores in URLs and names", async ({ app }) => {
  const reply = `Updated the migration plan from ${URL}, keeping max_replication_lag at 30. The _only_ open question is the cutover date.`;
  await app.page.addInitScript((output) => {
    window.aetherFakeIntegrations = { aiClis: ["claude"], aiOutput: output };
  }, reply);
  await openWorst(app);
  await app.openMenu();
  await app.menu
    .getByRole("button")
    .filter({ hasText: "Edit with AI" })
    .click();
  await app.menu.getByRole("button").filter({ hasText: "Claude Code" }).click();
  await app.page
    .getByPlaceholder("Describe how to edit the current page...")
    .fill("Summarize the open questions");
  await app.page.keyboard.press("Enter");
  const toast = app.page.getByText("AI edit complete").locator("+ div");
  await expect(toast).toHaveText(reply.replace("_only_", "only"));
  await expect(toast.locator("em")).toHaveText(["only"]);
  // The toast slides in
  await expect
    .poll(() => app.page.evaluate(() => document.getAnimations().length))
    .toBe(0);
  await app.screenshot("ai-reply-underscores");
});

test("link suggestions tell same-title pages apart by their parent", async ({
  app,
}) => {
  await app.seed({
    "Index.md": "# Index\n\nEnd",
    "Project Alpha/Meeting notes.md": "# Meeting notes\n\nSame first line",
    "Project Beta/Q3/Meeting notes.md": "# Meeting notes\n\nSame first line",
    "Weekly review.md": "# Weekly review\n\nAgenda",
  });
  await app.open("Index");
  await app.typeAtEnd("End", " [[e");
  const list = app.page.locator("[data-tippy-root]");
  await expect(list).toContainText("Weekly review");
  await expect(list).toContainText("Meeting notesProject Alpha");
  await expect(list).toContainText("Meeting notesProject Beta / Q3");
  // A title no other page has keeps its first line
  await expect(list).toContainText("Agenda");
  await app.screenshot("wikilink-same-titles");
});
