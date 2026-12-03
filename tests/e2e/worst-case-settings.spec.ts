import type { Locator } from "@playwright/test";
import type { ConflictFile, GitStatus } from "../../src/services/git";
import { expect, test, VAULT_KEY, type AetherApp } from "./app";
import type { FakeConflicts } from "./fake-merge";

// Worst-case data for Settings, the vault dialogs, the Notion import, the
// merge editor, and the shortcuts list. 641 px is the narrowest desktop
// layout: at 640 and below the app shows its phone layout.

const WORKSPACE =
  "/Users/aleksandra.wisniewska-kowalczyk/Library/Mobile Documents/com~apple~CloudDocs/Northwind Industries Holdings/Engineering Knowledge Base";
const BRANCH =
  "aleksandra.wisniewska-kowalczyk/ENG-12345-migrate-runbooks-to-the-new-incident-review-template";
const IGNORED = "Northwind_Industries_Holdings_Engineering_Archive_2019_2023";
const UNBREAKABLE_TITLE =
  "northwind.industries.holdings.acquisition.due.diligence.q3.2026";
const LONG_TITLE =
  "Q3 2026 Board Meeting Notes: Northwind Industries Holdings Acquisition Due Diligence";
const LONG_PATH_ERROR =
  "It opens /Users/aleksandra.wisniewska-kowalczyk/Library/Mobile_Documents/com~apple~CloudDocs/Northwind_Industries_Holdings_Engineering_Knowledge_Base instead.";

const zip = (part: number) =>
  `/Users/aleksandra.wisniewska-kowalczyk/Downloads/63045508-5336-4f9b-9612-6c04f9b251b2_Export-684eafe5-5920-4af9-b9b4-c2247c3b7519-Part-${part}.zip`;

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error(`${String(locator)} is not laid out`);
  return found;
}

/** `inner`'s right edge is inside `outer`'s. */
async function expectInside(inner: Locator, outer: Locator) {
  const a = await box(inner);
  const b = await box(outer);
  expect(
    a.x + a.width,
    `${String(inner)} past the right of ${String(outer)}`,
  ).toBeLessThan(b.x + b.width + 0.5);
}

/** `locator` is fully inside the window, so it can be seen and clicked. */
async function expectOnScreen(app: AetherApp, locator: Locator) {
  const a = await box(locator);
  const size = app.page.viewportSize();
  if (!size) throw new Error("No viewport");
  expect(a.y, `${String(locator)} above the window`).toBeGreaterThanOrEqual(0);
  expect(
    a.y + a.height,
    `${String(locator)} below the window`,
  ).toBeLessThanOrEqual(size.height);
}

function section(app: AetherApp, heading: string) {
  return app.page.locator("section").filter({
    has: app.page.getByRole("heading", { name: heading, exact: true }),
  });
}

test("a long branch keeps Push & track inside the Version Control card, apart from its label", async ({
  app,
}) => {
  await app.page.setViewportSize({ width: 641, height: 720 });
  await app.page.addInitScript(
    (seed) => {
      window.aetherFakeConflicts = seed;
    },
    { files: [] } satisfies FakeConflicts,
  );
  const status: GitStatus = {
    isRepo: true,
    hasRemote: true,
    hasUpstream: false,
    remoteUrl:
      "git@github.example.com:northwind-industries-holdings/engineering-knowledge-base-and-runbooks-archive.git",
    changedCount: 1,
    aheadCount: -1,
    behindCount: -1,
    currentBranch: BRANCH,
  };
  await app.answer({ git_get_status: status });
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.openSettings();

  const git = section(app, "Version Control");
  const push = git.getByRole("button", { name: /^Push & track/ });
  await expect(push).toHaveAttribute("title", `Push & track '${BRANCH}'`);
  await expectInside(push, git);
  const label = git.getByText("Status", { exact: true });
  const value = git.getByText(`On branch ${BRANCH}`);
  const labelBox = await box(label);
  expect((await box(value)).x).toBeGreaterThanOrEqual(
    labelBox.x + labelBox.width + 8,
  );
  await push.scrollIntoViewIfNeeded();
  await app.screenshot("version-control-long-branch");
});

test("a long workspace path keeps its folder name, and every button stays in the column", async ({
  app,
}) => {
  await app.page.setViewportSize({ width: 641, height: 720 });
  await app.answer({ get_workspace: WORKSPACE });
  await app.seed({
    "Plan.md": "# Plan\n",
    ".aether/settings.json": JSON.stringify({
      ignoredPatterns: ["node_modules", IGNORED],
    }),
  });
  await app.openSettings();

  const workspace = section(app, "Workspace");
  await expect(workspace.getByTitle(WORKSPACE)).toBeVisible();
  const folder = workspace.getByText("Engineering Knowledge Base", {
    exact: true,
  });
  await expect(folder).toBeVisible();
  await expectInside(folder, workspace);
  await expectInside(
    workspace.getByRole("button", { name: "Open workspace folder" }),
    workspace,
  );
  const transfer = section(app, "Export and Import");
  await expectInside(
    transfer.getByRole("button", { name: "Import from Notion" }),
    transfer,
  );
  await app.screenshot("workspace-long-path");

  const ignored = section(app, "Ignored Folders");
  await expect(ignored.getByTitle(IGNORED)).toBeVisible();
  const remove = ignored.getByRole("button", { name: `Remove ${IGNORED}` });
  await remove.scrollIntoViewIfNeeded();
  await expectInside(remove, ignored);
  await app.screenshot("ignored-folders-long-name");
});

test("thirty long Notion zips keep the dialog on screen, tell the parts apart, and show a long error inside it", async ({
  app,
}) => {
  await app.page.setViewportSize({ width: 641, height: 400 });
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.openSettings();
  await app.pickFile(Array.from({ length: 30 }, (_, i) => zip(i + 1)));
  await app.page.getByRole("button", { name: "Import from Notion" }).click();

  const dialog = app.page.getByRole("alertdialog");
  await expectOnScreen(app, dialog);
  await expectOnScreen(
    app,
    dialog.getByRole("heading", { name: "Import from Notion" }),
  );
  const importButton = dialog.getByRole("button", {
    name: "Import",
    exact: true,
  });
  await expectOnScreen(app, importButton);
  await expect(dialog.getByText("-Part-30.zip", { exact: true })).toBeVisible();
  await expect(dialog.getByTitle(zip(30))).toBeVisible();
  await app.screenshot("notion-thirty-zips");

  await app.fail(
    "import_notion",
    `Could not read the export. ${LONG_PATH_ERROR}`,
  );
  await importButton.click();
  const error = dialog.getByRole("alert");
  await expect(error).toBeVisible();
  await expectInside(error, dialog);
  await app.screenshot("notion-long-error");
});

test("a long skipped reason and 500 long page titles stay inside the Notion dialog", async ({
  app,
}) => {
  await app.seedVault({ key: VAULT_KEY, unlocked: true });
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.openSettings();
  await app.pickFile([zip(1)]);
  await app.page.getByRole("button", { name: "Import from Notion" }).click();
  const dialog = app.page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect.poll(() => app.calls("import_notion")).toHaveLength(1);

  const files: Record<string, string> = {};
  const ids: string[] = [];
  const nested = [
    "Company Handbook and Operating Principles",
    "Engineering Organisation",
    "Platform Infrastructure Team",
    "Kubernetes Clusters Production EU West",
    "Incident Reviews",
    "2026-11-14 Database Failover Postmortem and Follow-up Actions",
  ];
  let folder = "";
  for (const title of nested) {
    files[`${folder}${title}.md`] = `# ${title}\n`;
    ids.push(`${folder}${title}`);
    folder += `${title}/`;
  }
  for (let i = 1; i <= 500; i += 1) {
    files[`${LONG_TITLE} ${i}.md`] = `# ${LONG_TITLE} ${i}\n`;
    ids.push(`${LONG_TITLE} ${i}`);
  }
  await app.page.evaluate(
    ([imported, pageIds]) =>
      window.aetherFake?.finishNotionImport?.(imported, {
        ids: pageIds,
        pages: pageIds.length,
        images: 0,
        files: 1,
        skipped: [
          {
            page: "Company Handbook and Operating Principles/Engineering Organisation",
            reason:
              "Unsupported block div.notion-collection_view-block, kept as plain text: https://www.notion.so/northwind/9f8e7d6c5b4a4c3d8e2f1a0b9c8d7e6f?v=1a0b9c8d7e6f4c3d8e2f9f8e7d6c5b4a&pvs=4",
          },
        ],
      }),
    [files, ids] as const,
  );
  await expect(dialog).toContainText("Imported 506 pages, 0 images and 1 file");
  await expectInside(dialog.getByRole("button", { name: "Done" }), dialog);
  await app.screenshot("notion-long-skipped-reason");

  await dialog.getByRole("button", { name: "Select private pages" }).click();
  for (const title of nested.slice(0, -1)) {
    await dialog.getByRole("button", { name: `Expand ${title}` }).click();
  }
  await expectInside(
    dialog.getByRole("button", { name: "Make 0 pages private" }),
    dialog,
  );
  await expectInside(
    dialog.getByRole("checkbox", { name: `${LONG_TITLE} 100` }),
    dialog,
  );
  // Titles that differ only at the end truncate alike
  await expect(dialog.getByTitle(`${LONG_TITLE} 100`)).toBeVisible();
  await app.screenshot("private-picker-long-titles");
});

test("Make public on a page with an unbreakable title keeps the title and buttons inside the dialog", async ({
  app,
}) => {
  await app.page.setViewportSize({ width: 641, height: 400 });
  await app.seedVault({
    key: VAULT_KEY,
    unlocked: true,
    privateRoots: [UNBREAKABLE_TITLE],
  });
  await app.seed({ [`${UNBREAKABLE_TITLE}.md`]: `# ${UNBREAKABLE_TITLE}\n` });
  await app.rowMenu(UNBREAKABLE_TITLE, "Make public");

  const dialog = app.page.getByRole("alertdialog");
  await expectInside(dialog.getByRole("heading"), dialog);
  await expectInside(
    dialog.getByRole("button", { name: "Make public" }),
    dialog,
  );
  await app.screenshotThemes("make-public-unbreakable-title");
});

test("a long Enter key error keeps Unlock inside the dialog", async ({
  app,
}) => {
  await app.seedVault({ key: VAULT_KEY, unlocked: false });
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.openSettings();
  await section(app, "Private Pages")
    .getByRole("button", { name: "Enter key" })
    .click();
  await app.fail(
    "vault_enter_key",
    `This key does not open this workspace's private pages. ${LONG_PATH_ERROR}`,
  );
  const dialog = app.page.getByRole("alertdialog");
  await dialog.getByPlaceholder("aether-key-...").fill(VAULT_KEY);
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expectInside(dialog.getByRole("alert"), dialog);
  await expectInside(dialog.getByRole("button", { name: "Unlock" }), dialog);
  await app.screenshot("enter-key-long-error");
});

test("a merge conflict's truncated file name can be read in full", async ({
  app,
}) => {
  const path =
    "Company Handbook and Operating Principles/Engineering Organisation/2026-11-14 Database Failover Postmortem and Follow-up Actions.md";
  const file: ConflictFile = {
    path,
    isPrivate: false,
    pickOnly: false,
    oursDeleted: false,
    theirsDeleted: false,
    chunks: [{ kind: "conflict", ours: "Monday.\n", theirs: "Friday.\n" }],
  };
  await app.page.addInitScript(
    (seed) => {
      window.aetherFakeConflicts = seed;
    },
    { files: [file] } satisfies FakeConflicts,
  );
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.page.getByRole("button", { name: "Sync" }).click();
  const editor = app.page.getByRole("alertdialog", {
    name: "Resolve conflicts",
  });
  await expect(
    editor.getByRole("list", { name: "Conflicting pages" }).getByTitle(path),
  ).toBeVisible();
  await app.screenshot("merge-long-file-name");
});

test("the shortcuts list shows every description in full at the narrowest window", async ({
  app,
}) => {
  await app.page.setViewportSize({ width: 641, height: 720 });
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.page.keyboard.press("ControlOrMeta+/");
  const dialog = app.page.getByRole("alertdialog", { name: "Shortcuts" });
  const description = dialog.getByText("Run a row in a menu sub-view", {
    exact: true,
  });
  await expect(description).toBeVisible();
  const clipped = await description.evaluate(
    (el) => el.scrollWidth > el.clientWidth,
  );
  expect(clipped).toBe(false);
  await app.screenshot("shortcuts-narrow");
});
