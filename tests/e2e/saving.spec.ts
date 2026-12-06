import { expect, test, type AetherApp } from "./app";

const PAGE = "# Page\n\n[Child](Page/Child.md)\n\nBody\n";

async function renameWhileSaveHeld(app: AetherApp) {
  await app.seed({
    "Page.md": PAGE,
    "Page/Child.md": "# Child\n",
  });
  await app.row("Page").click();
  await expect(app.editor.locator("h1")).toHaveText("Page");
  await app.hold("save_page");
  await app.typeAtEnd("Page", " Two");
  await app.editor.getByText("Body", { exact: true }).click();
  await app.page.keyboard.press("End");
  await expect.poll(() => app.calls("save_page")).toHaveLength(1);
}

test("a title rename that rewrites links keeps the cursor and what was typed during the save", async ({
  app,
}) => {
  await renameWhileSaveHeld(app);
  await app.page.keyboard.type(" more");
  await app.release("save_page");

  const saved = "# Page Two\n\n[Child](Page%20Two/Child.md)\n\nBody more";
  await expect.poll(() => app.file("Page Two.md")).toBe(saved);
  await expect(app.editor.getByRole("link", { name: "Child" })).toHaveAttribute(
    "href",
    "Page%20Two/Child.md",
  );
  await expect(app.editor).toBeFocused();
  await app.page.keyboard.type("!");
  await expect.poll(() => app.file("Page Two.md")).toBe(`${saved}!`);
  expect(await app.fileList()).toEqual(["Page Two.md", "Page Two/Child.md"]);
  await app.screenshot("renamed-while-typing");
});

test("a save that comes due during the one in flight goes to the renamed page", async ({
  app,
}) => {
  await app.page.clock.install();
  await renameWhileSaveHeld(app);
  await app.page.keyboard.type(" more");
  await app.page.clock.runFor(1000);

  await app.release("save_page");
  await expect
    .poll(() => app.file("Page Two.md"))
    .toBe("# Page Two\n\n[Child](Page%20Two/Child.md)\n\nBody more");
  expect(await app.fileList()).toEqual(["Page Two.md", "Page Two/Child.md"]);
});

test("dragging the open page right after typing saves the typing to the moved page", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({
    "Trip.md": "# Trip\n\nDay one\n",
    "Box.md": "# Box\n",
  });
  await app.row("Trip").click();
  await app.typeAtEnd("Day one", " done");
  await app.drag("Trip", "Box");

  await expect
    .poll(() => app.file("Box/Trip.md"))
    .toBe("# Trip\n\nDay one done");
  await expect(app.editor).toContainText("Day one done");
  await app.page.clock.runFor(1000);
  expect(await app.fileList()).toEqual(["Box.md", "Box/Trip.md"]);
});

test("dragging the page of the open sub-page right after typing saves the typing to the moved sub-page", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({
    "Page.md": "# Page\n",
    "Page/Child.md": "# Child\n\nNotes\n",
    "Box.md": "# Box\n",
  });
  await app.expand("Page");
  await app.row("Child").click();
  await app.typeAtEnd("Notes", " kept");
  await app.drag("Page", "Box");

  await expect
    .poll(() => app.file("Box/Page/Child.md"))
    .toBe("# Child\n\nNotes kept");
  await app.page.clock.runFor(1000);
  expect(await app.fileList()).toEqual([
    "Box.md",
    "Box/Page.md",
    "Box/Page/Child.md",
  ]);
});

test("moving a page whose sub-page the open page links to keeps what was just typed", async ({
  app,
}) => {
  await app.seed({
    "Index.md": "# Index\n\n[Trip](Plans/Trip.md)\n\nNotes\n",
    "Plans.md": "# Plans\n",
    "Plans/Trip.md": "# Trip\n",
    "Box.md": "# Box\n",
  });
  await app.row("Index").click();
  await app.typeAtEnd("Notes", " soon");
  await app.drag("Plans", "Box");

  await expect(app.editor.getByRole("link", { name: "Trip" })).toHaveAttribute(
    "href",
    "Box/Plans/Trip.md",
  );
  await expect(app.editor).toContainText("Notes soon");
  await expect
    .poll(() => app.file("Index.md"))
    .toBe("# Index\n\n[Trip](Box/Plans/Trip.md)\n\nNotes soon");
  await app.screenshot("page-moved-after-typing");
});

test("in source mode, switching pages right after typing saves the typing", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({ "Draft.md": "# Draft\n\nBody\n", "Other.md": "# Other\n" });
  await app.row("Draft").click();
  await expect(app.editor.locator("h1")).toHaveText("Draft");
  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  const source = app.page.locator("textarea");
  await expect(source).toHaveValue(/Body/);
  await source.fill("# Draft\n\nBody typed\n");

  await app.row("Other").click();

  await expect(app.editor.locator("h1")).toHaveText("Other");
  await expect.poll(() => app.file("Draft.md")).toMatch(/Body typed/);
  await app.screenshot("source-edit-saved-on-switch");
});

test("Quick commit saves the edit being typed before it commits", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.page.addInitScript(() => {
    window.aetherFakeConflicts = { files: [], uncommitted: ["Notes.md"] };
  });
  await app.seed({
    "Notes.md": "# Notes\n\nOld\n",
    "Plan.md": "# Plan\n\nDraft\n",
  });
  await app.open("Plan");
  await app.typeAtEnd("Draft", " two");
  await app.page.getByRole("button", { name: "Quick commit" }).click();
  await expect
    .poll(async () =>
      (await app.calls())
        .map((call) => call.cmd)
        .filter((cmd) => cmd === "save_page" || cmd === "git_commit"),
    )
    .toEqual(["save_page", "git_commit"]);
  expect(await app.savedMarkdown("Plan")).toBe("# Plan\n\nDraft two");
});

test("a failed save before Quick commit says so once", async ({ app }) => {
  await app.page.clock.install();
  await app.page.addInitScript(() => {
    window.aetherFakeConflicts = { files: [], uncommitted: ["Notes.md"] };
  });
  await app.seed({
    "Notes.md": "# Notes\n\nOld\n",
    "Plan.md": "# Plan\n\nDraft\n",
  });
  await app.open("Plan");
  await app.fail("save_page", "The disk is full.");
  await app.typeAtEnd("Draft", " two");
  await app.page.getByRole("button", { name: "Quick commit" }).click();
  await expect(
    app.page.getByRole("button", { name: "Quick commit" }),
  ).toBeEnabled();
  await expect(app.page.getByText("The disk is full.")).toHaveCount(1);
  expect(await app.calls("git_commit")).toEqual([]);
});

test("an edit made before the next frame after a page opens is saved", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({
    "First.md": "# First\n\nOne",
    "Second.md": "# Second\n\nTwo",
  });
  await app.open("First");
  await expect(app.editor.locator("h1")).toHaveText("First");

  const now = await app.page.evaluate(() => Date.now());
  await app.page.clock.pauseAt(now + 1000);
  await app.row("Second").click();
  await expect(app.editor.locator("h1")).toHaveText("Second");
  await app.typeAtEnd("Two", " more");

  await app.page.clock.runFor(1000);
  await expect.poll(() => app.file("Second.md")).toBe("# Second\n\nTwo more");
  await app.screenshot("edit-before-first-frame");
});
