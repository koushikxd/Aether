import { expect, test, type AetherApp } from "./app";

// The Rust importer's output for tests/fixtures/notion/aether-import-fixture.zip;
// `cargo test notion_import` checks it byte for byte.
const COVER = "Cover image not imported, Aether pages have no covers";
const EXPECTED = "/tests/fixtures/notion/expected/";
const IMPORTED = [
  "Aether Import Fixture",
  "Aether Import Fixture/Child Page",
  "Aether Import Fixture/Child Page/Grandchild Page",
  "Aether Import Fixture/Child Page-1",
  "Aether Import Fixture/Untitled",
  "Aether Import Fixture/Tasks DB",
  "Aether Import Fixture/Tasks DB/Draft outline",
  "Aether Import Fixture/Tasks DB/Check layout",
  "Aether Import Fixture/Tasks DB/Review export",
];

async function expectedPages(app: AetherApp): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const id of IMPORTED) {
    const response = await app.page.request.get(
      `${EXPECTED}${encodeURI(id)}.md`,
    );
    expect(response.ok(), id).toBe(true);
    files[`${id}.md`] = await response.text();
  }
  return files;
}

test("imported Notion pages save back unchanged from the editor", async ({
  app,
}) => {
  const files = await expectedPages(app);
  await app.seed({
    ...files,
    "assets/image.png": "png",
    "assets/image-1.png": "png",
    "assets/fixture-document.pdf": "%PDF-1.4",
  });

  for (const id of IMPORTED) {
    await app.open(id);
    const title = app.editor.locator("h1").first();
    const name = id.split("/").pop() ?? id;
    await expect(title).toHaveText(name.replace(/-1$/, ""));
    await app.resave(name.replace(/-1$/, ""));
    await expect
      .poll(() => app.savedMarkdown(id), { message: id })
      .toBe(files[`${id}.md`]);
  }
  await app.open(IMPORTED[0]);
  await expect(app.editor.locator("[data-callout]")).toContainText(
    "First callout line.",
  );
  const equation = app.editor.locator('[data-type="inline-math"]');
  await expect(equation).toHaveAttribute("data-latex", "a^2 + b^2 = c^2");
  await expect(equation.locator(".katex")).toBeVisible();
  await app.screenshot("imported-parent-page");
});

test("Import from Notion imports at the root, shows progress, a summary with skipped items, and offers only the imported pages as private", async ({
  app,
}) => {
  await app.seed({ "Plan.md": "# Plan\n" });
  const zips = [
    "/Users/me/Downloads/Export-Part-1.zip",
    "/Users/me/Downloads/Export-Part-2.zip",
  ];
  await app.openSettings();
  await expect(app.page.getByText(/^In Notion, export as HTML/)).toHaveText(
    "In Notion, export as HTML with Include subpages and Create folders for subpages turned on. Then pick every .zip file it gives you.",
  );
  await app.pickFile(zips);
  await app.page.getByRole("button", { name: "Import from Notion" }).click();

  const dialog = app.page.getByRole("alertdialog");
  await expect(dialog).toContainText("Export-Part-1.zip");
  await expect(dialog).toContainText("Export-Part-2.zip");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect
    .poll(() => app.calls("import_notion"))
    .toEqual([{ cmd: "import_notion", args: { paths: zips } }]);

  await app.emit("notion-import-progress", { current: 4, total: 9 });
  await expect(dialog).toContainText("Imported 4 of 9 pages");

  await app.page.evaluate(
    (cover) =>
      window.aetherFake?.finishNotionImport?.(
        {
          "Roadmap.md": "# Roadmap\n",
          "Roadmap/Q1.md": "# Q1\n",
        },
        {
          ids: ["Roadmap", "Roadmap/Q1"],
          pages: 9,
          images: 2,
          files: 1,
          skipped: [
            {
              page: "Roadmap",
              reason: "Unsupported block div.timeline, kept as plain text",
            },
            { page: "Roadmap", reason: cover },
            { page: "Roadmap/Q1", reason: cover },
            { page: "Roadmap/Q2", reason: cover },
          ],
        },
      ),
    COVER,
  );
  await expect(dialog).toContainText("Imported 9 pages, 2 images and 1 file");
  await expect(dialog).toContainText("Skipped items (4)");
  const skipped = dialog.getByRole("listitem");
  await expect(skipped).toHaveCount(2);
  await expect(skipped.nth(0)).toContainText(
    "Unsupported block div.timeline, kept as plain text",
  );
  await expect(skipped.nth(1)).toContainText(COVER);
  await expect(skipped.nth(1).getByText("Roadmap/Q2")).toBeHidden();
  await skipped.nth(1).getByText("3 pages").click();
  await expect(skipped.nth(1).getByText("Roadmap/Q2")).toBeVisible();
  await app.screenshot("notion-import-summary");

  await dialog.getByRole("button", { name: "Select private pages" }).click();
  await expect(dialog.getByRole("checkbox", { name: "Roadmap" })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Plan" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Back" }).click();

  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  await app.page.getByRole("button", { name: /^Back/ }).click();
  await expect(app.sidebar.getByText("Roadmap", { exact: true })).toBeVisible();
  // Imported pages start collapsed
  await expect(app.row("Roadmap")).toHaveAttribute("aria-expanded", "false");
  await expect(app.row("Q1")).toBeHidden();
});

test("a long export file name truncates inside the import dialog", async ({
  app,
}) => {
  await app.seed({ "Plan.md": "# Plan\n" });
  const name =
    "63045508-5336-4f9b-9612-6c04f9b251b2_Export-684eafe5-5920-4af9-b9b4-c2247c3b7519.zip";
  await app.openSettings();
  await app.pickFile([`/Users/me/Downloads/${name}`]);
  await app.page.getByRole("button", { name: "Import from Notion" }).click();

  const dialog = app.page.getByRole("alertdialog");
  const box = await dialog.boundingBox();
  const item = await dialog.getByTitle(name).boundingBox();
  const button = await dialog
    .getByRole("button", { name: "Import", exact: true })
    .boundingBox();
  if (!box || !item || !button) throw new Error("Dialog is not laid out");
  expect(item.x + item.width).toBeLessThanOrEqual(box.x + box.width);
  expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width);
  await app.screenshot("notion-import-long-name");
});
