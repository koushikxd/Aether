import type { ConflictFile } from "../../../src/services/git";
import { expect, test, type AetherApp } from "../app";
import type { FakeConflicts } from "../fake-merge";

const FILES = {
  "Inbox.md": "# Inbox\n\nTo sort\n",
  "Ideas.md": "# Ideas\n\nA garden\n",
};

const REFUSED =
  "The remote refused the push (non-fast-forward). Sync again to pull its changes first.";

const CONTEXT = Array.from({ length: 12 }, (_, i) => `Step ${i + 1}\n`).join(
  "",
);

const PLAN: ConflictFile = {
  path: "Work/Plan.md",
  isPrivate: false,
  pickOnly: false,
  oursDeleted: false,
  theirsDeleted: false,
  chunks: [
    { kind: "same", text: "# Plan\n\n" },
    {
      kind: "conflict",
      ours: "Ship on Monday.\n",
      theirs: "Ship on Friday.\n",
    },
    { kind: "same", text: `\n${CONTEXT}\n` },
    { kind: "conflict", ours: "- Owner: me\n", theirs: "- Owner: Sam\n" },
  ],
};

const BANK: ConflictFile = {
  path: "Finance/Bank.md",
  isPrivate: true,
  pickOnly: false,
  oursDeleted: false,
  theirsDeleted: false,
  chunks: [
    { kind: "same", text: "# Bank\n\n" },
    { kind: "conflict", ours: "Balance: 100\n", theirs: "Balance: 120\n" },
  ],
};

async function seedRepo(
  app: AetherApp,
  remote: FakeConflicts = { files: [] },
  files: Record<string, string> = FILES,
) {
  await app.page.addInitScript((seed) => {
    window.aetherFakeConflicts = seed;
  }, remote);
  await app.seed(files);
}

/** The git commands that syncs ran, in order. */
async function gitRuns(app: AetherApp): Promise<string[]> {
  const runs = ["git_commit", "git_sync", "git_push_with_upstream"];
  return (await app.calls())
    .map((call) => call.cmd)
    .filter((cmd) => runs.includes(cmd));
}

/** Android sends the app to the background, or brings it back. */
async function setVisibility(app: AetherApp, state: "visible" | "hidden") {
  await app.page.evaluate((visibility) => {
    Object.defineProperty(document, "visibilityState", {
      value: visibility,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

const synced = (app: AetherApp) => app.page.getByText(/^Synced \d/);
const syncNow = (app: AetherApp) =>
  app.page.getByRole("button", { name: "Sync now" });

async function openInbox(app: AetherApp) {
  await app.page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: /^Inbox/ })
    .tap();
  await expect(app.editor.locator("h1").first()).toHaveText("Inbox");
}

test("opening the app commits local changes, then pulls and pushes", async ({
  app,
}) => {
  await seedRepo(app, { files: [], uncommitted: ["Inbox.md"] });
  await expect(synced(app)).toBeVisible();
  expect(await gitRuns(app)).toEqual(["git_commit", "git_sync"]);
  await app.screenshot("synced-on-open");
});

test("coming back to the app syncs again", async ({ app }) => {
  await seedRepo(app);
  await expect(synced(app)).toBeVisible();
  expect(await gitRuns(app)).toEqual(["git_sync"]);

  await setVisibility(app, "hidden");
  await setVisibility(app, "visible");
  await expect.poll(() => gitRuns(app)).toEqual(["git_sync", "git_sync"]);
  await expect(synced(app)).toBeVisible();
});

test("a sync runs a few seconds after edits stop", async ({ app }) => {
  await app.page.clock.install();
  await seedRepo(app);
  await expect(synced(app)).toBeVisible();
  await openInbox(app);

  await app.typeAtEnd("To sort", " today");
  // Past the autosave delay, then the status refresh after the save
  await app.page.clock.runFor(1000);
  await expect.poll(() => app.file("Inbox.md")).toContain("today");
  await app.page.clock.runFor(1000);
  // The page's app bar shows sync state only when it needs the user
  await expect(app.page.getByText("Changes waiting")).toHaveCount(0);

  // More typing starts the wait again
  await app.page.keyboard.type(" and tomorrow");
  await app.page.clock.runFor(4000);
  expect(await gitRuns(app)).toEqual(["git_sync"]);
  await app.page.clock.runFor(2000);
  await expect
    .poll(() => gitRuns(app))
    .toEqual(["git_sync", "git_commit", "git_sync"]);
  expect(await app.file("Inbox.md")).toBe(
    "# Inbox\n\nTo sort today and tomorrow",
  );
  await app.page.getByRole("button", { name: "Back" }).tap();
  await expect(synced(app)).toBeVisible();
});

test("going to the background syncs waiting changes at once, and nothing else", async ({
  app,
}) => {
  await app.page.clock.install();
  await seedRepo(app);
  await expect(synced(app)).toBeVisible();
  await openInbox(app);
  await app.typeAtEnd("To sort", " today");
  await app.page.clock.runFor(2000);
  await app.page.getByRole("button", { name: "Back" }).tap();
  await expect(app.page.getByText("Changes waiting")).toBeVisible();
  await app.screenshot("changes-waiting");

  await setVisibility(app, "hidden");
  await expect
    .poll(() => gitRuns(app))
    .toEqual(["git_sync", "git_commit", "git_sync"]);
  // The sync after the edit already ran
  await app.page.clock.runFor(10_000);
  expect(await gitRuns(app)).toHaveLength(3);

  // With nothing waiting, hiding the app does not sync; coming back does
  const syncing = app.page.getByText("Syncing...", { exact: true });
  await expect(syncing).toHaveCount(0);
  await setVisibility(app, "hidden");
  await setVisibility(app, "visible");
  await expect.poll(() => gitRuns(app)).toHaveLength(4);
  await expect(syncing).toHaveCount(0);
  expect(await gitRuns(app)).toHaveLength(4);
});

test("Sync now runs one sync at a time, and triggers during it make one more", async ({
  app,
}) => {
  await seedRepo(app);
  await expect(synced(app)).toBeVisible();
  await app.screenshot("synced");

  await app.hold("git_sync");
  await syncNow(app).tap();
  await expect(app.page.getByText("Syncing...", { exact: true })).toBeVisible();
  await expect(syncNow(app)).toBeDisabled();
  await app.screenshot("syncing");
  await setVisibility(app, "visible");
  await setVisibility(app, "visible");
  expect(await gitRuns(app)).toEqual(["git_sync", "git_sync"]);

  await app.release("git_sync");
  await expect
    .poll(() => gitRuns(app))
    .toEqual(["git_sync", "git_sync", "git_sync"]);
  await expect(synced(app)).toBeVisible();
  expect(await gitRuns(app)).toHaveLength(3);
});

test("a failed sync says so in the header, and a tap shows why", async ({
  app,
}) => {
  await seedRepo(app);
  await expect(synced(app)).toBeVisible();

  await app.fail("git_sync", REFUSED);
  await syncNow(app).tap();
  const failed = app.page.getByRole("button", { name: "Sync failed" });
  await expect(failed).toBeVisible();
  await app.screenshot("sync-failed");

  await failed.tap();
  const detail = app.page.getByRole("alertdialog", { name: "Sync failed" });
  await expect(detail).toContainText(REFUSED);
  await app.screenshot("sync-failed-detail");
  await detail.getByRole("button", { name: "Close" }).tap();
  await expect(detail).toBeHidden();
  await expect(failed).toBeVisible();
});

test("after a failed sync, file changes do not retry it, and coming back does", async ({
  app,
}) => {
  await app.page.clock.install();
  await seedRepo(app);
  await expect(synced(app)).toBeVisible();
  await openInbox(app);
  await app.fail("git_sync", REFUSED);
  await app.typeAtEnd("To sort", " today");
  await app.page.clock.runFor(7000);
  await expect(
    app.page.getByRole("button", { name: "Sync failed" }),
  ).toBeVisible();
  const runs = (await gitRuns(app)).length;

  // A failed sync moves private pages out and back, which the watcher reports
  await app.writeExternally("Ideas.md", FILES["Ideas.md"]);
  await app.page.clock.runFor(10_000);
  expect(await gitRuns(app)).toHaveLength(runs);

  await setVisibility(app, "visible");
  await expect.poll(() => gitRuns(app)).toHaveLength(runs + 1);
});

test("after cloning an empty repository, the first sync pushes and sets the upstream", async ({
  app,
}) => {
  await seedRepo(app, {
    files: [],
    emptyRemote: true,
    uncommitted: ["Inbox.md", "Ideas.md"],
  });
  await expect(synced(app)).toBeVisible();
  expect(await gitRuns(app)).toEqual(["git_commit", "git_push_with_upstream"]);

  await syncNow(app).tap();
  await expect
    .poll(() => gitRuns(app))
    .toEqual(["git_commit", "git_push_with_upstream", "git_sync"]);
  await expect(synced(app)).toBeVisible();
  await expect(
    app.page.getByRole("button", { name: "Sync failed" }),
  ).toHaveCount(0);
});

test("after the first push to an empty repository fails, Try again pushes the commit", async ({
  app,
}) => {
  await app.page.clock.install();
  await seedRepo(app, { files: [], emptyRemote: true });
  await expect(synced(app)).toBeVisible();
  await openInbox(app);
  await app.fail("git_push_with_upstream", "Could not reach github.com.");
  await app.typeAtEnd("To sort", " today");
  await app.page.clock.runFor(7000);
  const failed = app.page.getByRole("button", { name: "Sync failed" });
  await expect(failed).toBeVisible();
  const pushes = async () =>
    (await gitRuns(app)).filter((cmd) => cmd === "git_push_with_upstream")
      .length;
  const before = await pushes();

  await app.recover("git_push_with_upstream");
  await failed.tap();
  await app.page.getByRole("button", { name: "Try again" }).tap();
  await expect.poll(pushes).toBe(before + 1);
  await expect(failed).toHaveCount(0);
  await app.page.getByRole("button", { name: "Back" }).tap();
  await expect(synced(app)).toBeVisible();
});

async function seedConflicts(app: AetherApp) {
  await seedRepo(
    app,
    { files: [PLAN, BANK] },
    { "Work/Plan.md": "# Plan\n", "Finance/Bank.md": "# Bank\n" },
  );
  const button = app.page.getByRole("button", { name: "Resolve conflicts" });
  // The sync on open stopped on conflicts
  await expect(button).toBeVisible();
  return button;
}

function mergeEditor(app: AetherApp) {
  return app.page.getByRole("alertdialog", { name: "Resolve conflicts" });
}

test("conflicts wait in the header; the merge editor opens full screen, one conflict at a time", async ({
  app,
}) => {
  const conflicts = await seedConflicts(app);
  await expect(mergeEditor(app)).toHaveCount(0);
  await app.screenshot("conflicts-in-header");

  await conflicts.tap();
  const editor = mergeEditor(app);
  await expect(editor).toBeVisible();
  const viewport = app.page.viewportSize();
  await expect
    .poll(() => editor.boundingBox())
    .toEqual({ x: 0, y: 0, width: viewport?.width, height: viewport?.height });

  const pages = editor.getByRole("navigation", { name: "Conflicting pages" });
  const changes = editor.getByRole("region", { name: "Changes" });
  const pick = (label: string) =>
    changes.getByRole("button", { name: label, exact: true });
  await expect(pages).toContainText("Page 1 of 2");
  await expect(pages).toContainText("Plan");
  await expect(changes).toContainText("Conflict 1 of 2");
  await expect(changes).toContainText("Ship on Monday.");
  await expect(changes).toContainText("Ship on Friday.");
  await expect(changes).not.toContainText("Owner");
  await app.screenshotThemes("merge-editor-first-conflict");
  for (const label of ["This device", "Other device", "Both"]) {
    const box = (await pick(label).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // The actions share a bar across the bottom
  const cancelBox = (await editor
    .getByRole("button", { name: "Cancel sync" })
    .boundingBox())!;
  const finishBox = (await editor
    .getByRole("button", { name: "Finish sync" })
    .boundingBox())!;
  expect(cancelBox.x).toBeLessThanOrEqual(16);
  expect(finishBox.x + finishBox.width).toBeGreaterThanOrEqual(
    viewport!.width - 16,
  );
  expect(finishBox.height).toBeGreaterThanOrEqual(44);

  await changes.getByRole("button", { name: "Next conflict" }).tap();
  await expect(changes).toContainText("Conflict 2 of 2");
  await expect(changes).toContainText("- Owner: Sam");
  await expect(
    changes.getByRole("button", { name: "Next conflict" }),
  ).toBeDisabled();
  await pick("Both").tap();
  await changes.getByRole("button", { name: "Previous conflict" }).tap();
  await expect(changes).toContainText("Conflict 1 of 2");
  await pick("Other device").tap();
  const plan = `# Plan\n\nShip on Friday.\n\n${CONTEXT}\n- Owner: me\n- Owner: Sam\n`;
  await expect(editor.getByLabel("Result")).toHaveValue(plan);
  await app.screenshot("merge-editor-picked");
  await editor.getByRole("button", { name: "Save" }).tap();

  // Saving moves on to the next page
  await expect(pages).toContainText("Page 2 of 2");
  await expect(pages).toContainText("Bank");
  await expect(pages).toContainText("Private");
  await expect(changes).toContainText("Conflict 1 of 1");
  await pick("This device").tap();
  await editor.getByRole("button", { name: "Save" }).tap();
  await pages.getByRole("button", { name: "Previous page" }).tap();
  await expect(pages).toContainText("Plan");
  await expect(pages).toContainText("Resolved");
  await app.screenshot("merge-editor-resolved");

  await editor.getByRole("button", { name: "Finish sync" }).tap();
  await expect(editor).toBeHidden();
  await expect(app.page.getByText("Merged and pushed")).toBeVisible();
  await expect(conflicts).toHaveCount(0);
  await expect(synced(app)).toBeVisible();
  expect(await app.file("Work/Plan.md")).toBe(plan);
  expect(await app.file("Finance/Bank.md")).toBe("# Bank\n\nBalance: 100\n");
  await app.screenshot("merged");
});

test("Back leaves the merge for later, no sync runs meanwhile, and Cancel sync aborts it", async ({
  app,
}) => {
  const conflicts = await seedConflicts(app);
  await conflicts.tap();
  const editor = mergeEditor(app);
  const thisDevice = editor
    .getByRole("region", { name: "Changes" })
    .getByRole("button", { name: "This device", exact: true });
  await thisDevice.tap();

  expect(await app.pressBack()).toBe(true);
  await expect(editor).toBeHidden();
  await setVisibility(app, "visible");
  await conflicts.tap();
  await expect(thisDevice).toHaveAttribute("aria-pressed", "true");

  await editor.getByRole("button", { name: "Cancel sync" }).tap();
  const confirm = app.page.getByRole("alertdialog", { name: "Cancel sync?" });
  await expect(confirm).toBeVisible();
  await app.screenshot("merge-editor-cancel");
  await confirm.getByRole("button", { name: "Cancel sync" }).tap();

  await expect(editor).toBeHidden();
  await expect(conflicts).toHaveCount(0);
  await expect.poll(() => app.calls("git_abort_merge")).toHaveLength(1);
  // Only the sync on open ran: the one on resume waited for the merge
  expect(await gitRuns(app)).toEqual(["git_sync"]);
});
