import { expect, SETTINGS, test, type AetherApp } from "./app";

/** The tree's row ids, top to bottom. */
function rowIds(app: AetherApp) {
  return app.sidebar
    .locator("[data-page-tree] [data-tree-row]")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-tree-row")),
    );
}

/**
 * Presses on row `source` and holds it over the top or bottom edge of row
 * `target`, where a drop places it before or after that row.
 */
async function holdOverEdge(
  app: AetherApp,
  source: string,
  target: string,
  edge: "top" | "bottom",
) {
  const from = await app.row(source).boundingBox();
  const to = await app.row(target).boundingBox();
  if (!from || !to) throw new Error("drag rows are not visible");
  const { mouse } = app.page;
  await mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await mouse.down();
  await mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, {
    steps: 3,
  });
  const y = edge === "top" ? to.y + 3 : to.y + to.height - 3;
  await mouse.move(to.x + to.width / 2, y, { steps: 10 });
}

test("dragging a page onto the bottom edge of another puts it below that page, and the order stays", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({
      pageOrder: { "Note 1": 0, "Note 2": 1, "Note 3": 2 },
    }),
    "Note 1.md": "# Note 1\n",
    "Note 2.md": "# Note 2\n",
    "Note 3.md": "# Note 3\n",
  });
  await expect.poll(() => rowIds(app)).toEqual(["Note 1", "Note 2", "Note 3"]);

  await holdOverEdge(app, "Note 1", "Note 2", "bottom");
  // A line under the row, not the nest ring around it
  await expect(app.row("Note 2").locator("[data-drop-line]")).toHaveAttribute(
    "data-drop-line",
    "after",
  );
  await app.screenshot("drop-line-below-note-2");
  await app.page.mouse.up();

  await expect.poll(() => rowIds(app)).toEqual(["Note 2", "Note 1", "Note 3"]);
  await expect(app.row("Note 2").locator("[data-drop-line]")).toHaveCount(0);
  // A reorder moves no file
  expect(await app.fileList()).toEqual(
    expect.arrayContaining(["Note 1.md", "Note 2.md", "Note 3.md"]),
  );
  expect((await app.settings()).pageOrder).toEqual({
    "Note 2": 0,
    "Note 1": 1,
    "Note 3": 2,
  });

  await app.reload();
  await expect.poll(() => rowIds(app)).toEqual(["Note 2", "Note 1", "Note 3"]);
  await app.screenshot("note-2-on-top-after-reload");
});

test("dropping a page between the sub-pages of another page moves it there, in that place", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({ pageOrder: { "Plans/A": 0, "Plans/B": 1 } }),
    "Plans.md": "# Plans\n",
    "Plans/A.md": "# A\n",
    "Plans/B.md": "# B\n",
    "Trip.md": "# Trip\n",
  });
  await app.expand("Plans");

  await holdOverEdge(app, "Trip", "B", "top");
  await expect(app.row("B").locator("[data-drop-line]")).toHaveAttribute(
    "data-drop-line",
    "before",
  );
  await app.page.mouse.up();

  await expect.poll(() => app.file("Plans/Trip.md")).toBe("# Trip\n");
  await expect
    .poll(() => rowIds(app))
    .toEqual(["Plans", "Plans/A", "Plans/Trip", "Plans/B"]);
  expect((await app.settings()).pageOrder).toEqual({
    "Plans/A": 0,
    "Plans/Trip": 1,
    "Plans/B": 2,
  });
  await app.screenshot("trip-placed-between-a-and-b");
});

test("a page held over its own sub-page shows no drop line", async ({
  app,
}) => {
  await app.seed({
    "Plans.md": "# Plans\n",
    "Plans/A.md": "# A\n",
  });
  await app.expand("Plans");

  await holdOverEdge(app, "Plans", "A", "bottom");
  await expect(app.row("A")).toBeVisible();
  await expect(app.sidebar.locator("[data-drop-line]")).toHaveCount(0);
  await app.page.mouse.up();

  expect(await app.file("Plans/A.md")).toBe("# A\n");
});

test("a page dropped under another parent right after a title edit goes in its place under its new name", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({
    [SETTINGS]: JSON.stringify({ pageOrder: { "Plans/A": 0, "Plans/B": 1 } }),
    "Plans.md": "# Plans\n",
    "Plans/A.md": "# A\n",
    "Plans/B.md": "# B\n",
    "Trip.md": "# Trip\n",
  });
  await app.expand("Plans");
  await app.row("Trip").click();
  // Freeze time so the 500 ms autosave is still pending at the drop
  await app.page.clock.pauseAt(
    await app.page.evaluate(() => Date.now() + 1000),
  );
  await app.editor.locator("h1").click();
  await app.page.keyboard.press("End");
  await app.page.keyboard.press("Shift+Home");
  await app.page.keyboard.type("Vacation");
  await holdOverEdge(app, "Trip", "B", "top");
  await app.page.mouse.up();
  await app.page.clock.resume();

  await expect.poll(() => app.fileList()).toContain("Plans/Vacation.md");
  await expect
    .poll(() => rowIds(app))
    .toEqual(["Plans", "Plans/A", "Plans/Vacation", "Plans/B"]);
  expect((await app.settings()).pageOrder).toEqual({
    "Plans/A": 0,
    "Plans/Vacation": 1,
    "Plans/B": 2,
  });
  await app.screenshot("renamed-trip-placed-between-a-and-b");
});
