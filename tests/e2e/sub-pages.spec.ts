import { expect, SETTINGS, test, type AetherApp } from "./app";

function toggle(app: AetherApp, name: string) {
  return app.row(name).locator("[data-sub-pages-toggle]");
}

test("a page and its sub-page folder show as one item that opens the page", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n\nThe page body.\n",
    "Page/Child.md": "# Child\n",
    "Page/Nested.md": "# Nested\n",
    "Page/Nested/Deep.md": "# Deep\n",
    "Lonely.md": "# Lonely\n",
  });

  await expect(app.row("Page")).toHaveCount(1);
  await expect(app.row("Page")).toHaveAttribute("aria-expanded", "false");
  await app.expand("Page");
  await app.expand("Nested");
  expect(await app.indent("Child")).toBeGreaterThan(await app.indent("Page"));
  expect(await app.indent("Deep")).toBeGreaterThan(await app.indent("Nested"));
  await expect(app.row("Lonely")).not.toHaveAttribute("aria-expanded");

  await app.row("Page").click();
  await expect(app.editor).toContainText("The page body.");
  await app.screenshot("merged-page-node");

  await toggle(app, "Page").click();
  await expect(app.row("Page")).toHaveAttribute("aria-expanded", "false");
  await expect(app.row("Child")).toBeHidden();
  await expect(app.editor).toContainText("The page body.");
});

test("New sub-page in the context menu creates and opens a nested page", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n",
    "Other.md": "# Other\n",
  });

  await app.rowMenu("Page", "New sub-page");

  await expect.poll(() => app.file("Page/Untitled.md")).toBe("");
  await expect(app.editor.locator("h1")).toHaveText("");
  await expect(app.row("Page")).toHaveCount(1);
  await expect(app.row("Page")).toHaveAttribute("aria-expanded", "true");
  expect(await app.indent("Untitled")).toBeGreaterThan(
    await app.indent("Page"),
  );
  await app.screenshot("new-sub-page-from-context-menu");
});

test("New sub-page on a page named like a hidden folder explains why it can't", async ({
  app,
}) => {
  await app.seed({ "build.md": "# build\n" });

  await app.rowMenu("build", "New sub-page");

  await expect(
    app.page.getByText(
      'The sidebar hides pages in a folder named "build". Rename the page first.',
    ),
  ).toBeVisible();
  expect(await app.fileList()).toEqual(["build.md"]);
  await app.screenshot("new-sub-page-under-hidden-folder-name");
});

test("the Sub-page slash command creates a sub-page and links to it", async ({
  app,
}) => {
  await app.seed({
    "a/My Page.md": "# My Page\n\nIntro\n",
  });
  await app.open("a/My Page");
  await app.expand("a");
  await app.slash("Intro", "sub-page");

  await expect.poll(() => app.file("a/My Page/Untitled.md")).toBe("");
  await expect
    .poll(() => app.savedMarkdown("a/My Page"))
    .toBe("# My Page\n\nIntro\n\n[Untitled](My%20Page/Untitled.md)");
  await expect(app.row("My Page")).toHaveAttribute("aria-expanded", "false");
  await expect(app.row("Untitled")).toBeHidden();

  const tabs = app.page.getByRole("tablist", { name: "Open pages" });
  await expect(tabs.getByRole("tab")).toHaveText(["My Page", "Untitled"]);
  await expect(
    tabs.getByRole("tab", { name: "Untitled", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(app.editor.locator("h1")).toHaveText("");
  await app.row("My Page").click();
  await app.editor.getByRole("link", { name: "Untitled" }).click();
  await expect(app.editor.locator("h1")).toHaveText("");
  await app.screenshot("sub-page-from-slash-command");
});

test("a line holding only a link that does not open a page stays a plain link", async ({
  app,
}) => {
  await app.seed({
    "Index.md": "# Index\n\n[Upper](Child.MD)\n\n[Query](Child.md?v=1)\n",
    "Child.md": "# Child\n",
  });
  await app.open("Index");
  await expect(app.editor.getByRole("link", { name: "Query" })).toBeVisible();

  await expect(app.editor.locator("[data-page-link-block]")).toHaveCount(0);
});

test("a line holding only a link to a page shows as a page block that opens it", async ({
  app,
}) => {
  const markdown =
    "# Index\n\n[Child](Index/Child.md)\n\nSee [Child](Index/Child.md) inline.\n\n[Site](https://example.com)\n\nEnd";
  await app.seed({
    "Index.md": markdown,
    "Index/Child.md": "# Child\n\nChild body.\n",
  });
  await app.open("Index");
  const blocks = app.editor.locator("[data-page-link-block]");
  await expect(blocks).toHaveCount(1);
  await expect(blocks).toHaveText("Child");
  await app.screenshot("page-link-block");

  const box = await blocks.boundingBox();
  if (!box) throw new Error("page block is not visible");
  await app.page.mouse.click(box.x + box.width - 10, box.y + box.height / 2);
  await expect(app.editor).toContainText("Child body.");

  await app.row("Index").click();
  await app.resave("End");
  await expect.poll(() => app.savedMarkdown("Index")).toBe(markdown);
});

test("renaming a page through its title moves its sub-pages", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({
      pinnedPageIds: ["Page/Child"],
    }),
    "Page.md": "# Page\n\nBody\n",
    "Page/Child.md": "# Child\n\n[Up](../Page.md)\n",
    "Index.md": "# Index\n\n[Child](Page/Child.md)\n",
  });
  await app.expand("Page");
  await app.row("Page").click();
  await app.editor.locator("h1").click();
  await app.page.keyboard.press("End");
  await app.page.keyboard.type(" (Two)");

  await expect
    .poll(() => app.file("Page (Two)/Child.md"))
    .toBe("# Child\n\n[Up](../Page%20%28Two%29.md)\n");
  expect(await app.fileList()).toEqual([
    "Index.md",
    "Page (Two).md",
    "Page (Two)/Child.md",
  ]);
  expect(await app.file("Index.md")).toBe(
    "# Index\n\n[Child](Page%20%28Two%29/Child.md)\n",
  );
  expect((await app.settings()).pinnedPageIds).toEqual(["Page (Two)/Child"]);

  await expect(app.row("Page (Two)")).toHaveAttribute("aria-expanded", "true");
  await app.row("Child").click();
  await app.editor.getByRole("link", { name: "Up" }).click();
  await expect(app.editor.locator("h1")).toHaveText("Page (Two)");
  await app.screenshot("renamed-page-with-sub-page");
});

test("opening a sub-page right after renaming its page follows the rename", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n",
    "Page/Child.md": "# Child\n\nChild body\n",
  });
  await app.expand("Page");
  await app.row("Page").click();
  await app.editor.locator("h1").click();
  await app.page.keyboard.press("End");
  await app.page.keyboard.press("Shift+Home");
  await app.page.keyboard.type("Renamed");
  await app.row("Child").click();
  await expect(app.row("Renamed")).toBeVisible();

  await app.typeAtEnd("Child body", " edited");

  await expect
    .poll(() => app.file("Renamed/Child.md"))
    .toBe("# Child\n\nChild body edited");
  expect(await app.fileList()).toEqual(["Renamed.md", "Renamed/Child.md"]);
  await app.screenshot("sub-page-opened-during-rename");
});

test("deleting a page asks first, counting what goes, then deletes it all", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({
      pinnedPageIds: ["Page/A", "Keep"],
    }),
    "Page.md": "# Page\n",
    "Page/A.md": "# A\n\nInside A\n",
    "Page/B.md": "# B\n",
    "Page/B/C.md": "# C\n",
    "Page/spec.pdf": "pdf",
    "Keep.md": "# Keep\n",
  });
  await app.expand("Page");
  await app.row("A").click();
  await expect(app.editor).toContainText("Inside A");

  await app.rowMenu("Page", "Delete");
  const dialog = app.page.getByRole("alertdialog");
  await expect(dialog).toContainText(
    "This also deletes 3 sub-pages and 1 other file.",
  );
  await app.screenshot("delete-page-confirmation");

  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => app.fileList()).toEqual(["Keep.md"]);
  expect((await app.settings()).pinnedPageIds).toEqual(["Keep"]);
  await expect(app.row("Page")).toHaveCount(0);
  await expect(app.editor).toBeHidden();
});

test("Delete stays disabled until the sub-pages are counted", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n",
    "Page/A.md": "# A\n",
  });
  await app.hold("sub_page_counts");

  await app.rowMenu("Page", "Delete");
  const dialog = app.page.getByRole("alertdialog");
  const confirm = dialog.getByRole("button", { name: "Delete" });
  await expect(confirm).toBeDisabled();
  await app.screenshot("delete-page-counting");

  await app.release("sub_page_counts");
  await expect(dialog).toContainText("This also deletes 1 sub-page.");
  await expect(confirm).toBeEnabled();
});

test("dragging moves a page with its sub-pages, and dropping on a leaf page nests it", async ({
  app,
}) => {
  await app.seed({
    "Page.md": "# Page\n",
    "Page/Child.md": "# Child\n\n[Up](../Page.md)\n",
    "Archive.md": "# Archive\n",
    "Archive/Old.md": "# Old\n",
    "Loose.md": "# Loose\n",
  });

  await app.drag("Page", "Archive");
  await expect
    .poll(() => app.fileList())
    .toEqual([
      "Archive.md",
      "Archive/Old.md",
      "Archive/Page.md",
      "Archive/Page/Child.md",
      "Loose.md",
    ]);
  expect(await app.file("Archive/Page/Child.md")).toBe(
    "# Child\n\n[Up](../Page.md)\n",
  );

  await app.drag("Loose", "Old");
  await expect.poll(() => app.file("Archive/Old/Loose.md")).toBe("# Loose\n");
  await expect(app.row("Old")).toHaveAttribute("aria-expanded", "true");
  await app.screenshot("page-dragged-into-archive");
});

test("dropping a page onto a collapsed page expands it to show the moved page", async ({
  app,
}) => {
  await app.seed({
    "Archive.md": "# Archive\n",
    "Archive/Old.md": "# Old\n",
    "Loose.md": "# Loose\n",
  });
  await expect(app.row("Archive")).toHaveAttribute("aria-expanded", "false");

  await app.drag("Loose", "Archive");
  await expect.poll(() => app.file("Archive/Loose.md")).toBe("# Loose\n");
  await expect(app.row("Archive")).toHaveAttribute("aria-expanded", "true");
  await expect(app.row("Loose")).toBeVisible();
  await app.screenshot("page-dropped-onto-collapsed-page");
});
