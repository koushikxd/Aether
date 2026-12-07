import { expect, SETTINGS, test, type AetherApp } from "./app";

const CREATED = ".aether/created.tsv";

function created(times: Record<string, number>): string {
  const entries = Object.entries(times);
  entries.sort(([a], [b]) => (a < b ? -1 : 1));
  return entries.map(([id, secs]) => `${secs}\t${id}\n`).join("");
}

function pageIds(app: AetherApp) {
  return app.sidebar
    .locator("[data-page-tree] [data-tree-row]")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-tree-row")),
    );
}

function pinned(app: AetherApp) {
  return app.sidebar.getByRole("region", { name: "Pinned" });
}

async function sortBy(
  app: AetherApp,
  list: "pages" | "pinned pages",
  ...choices: string[]
) {
  for (const choice of choices) {
    await app.sidebar.getByRole("button", { name: `Sort ${list}` }).click();
    await app.page
      .getByRole("menuitemradio", { name: choice, exact: true })
      .click();
    await expect(app.page.getByRole("menu")).toBeHidden();
  }
}

test("the Pinned header shows only with pins, both headers collapse and stay collapsed after a reload, and the pinned list has room below it", async ({
  app,
}) => {
  await app.seed({ "Alpha.md": "# Alpha\n", "Beta.md": "# Beta\n" });
  const pagesHeader = app.sidebar.getByRole("button", {
    name: "Pages",
    exact: true,
  });
  await expect(pagesHeader).toHaveAttribute("aria-expanded", "true");
  await expect(pinned(app)).toHaveCount(0);

  await app.rowMenu("Alpha", "Pin");
  const pinnedHeader = app.sidebar.getByRole("button", {
    name: "Pinned",
    exact: true,
  });
  await expect(pinnedHeader).toHaveAttribute("aria-expanded", "true");
  await expect(pinned(app).locator("[data-pinned-row]")).toHaveText(["Alpha"]);
  const lastPin = await pinned(app).locator("[data-pinned-row]").boundingBox();
  const header = await pagesHeader.boundingBox();
  expect(
    lastPin && header && header.y - (lastPin.y + lastPin.height),
  ).toBeGreaterThanOrEqual(12);
  await app.screenshot("sidebar-headers");

  await pinnedHeader.click();
  await pagesHeader.click();
  await expect(pinned(app).locator("[data-pinned-row]")).toHaveCount(0);
  await expect(app.sidebar.locator("[data-tree-row]")).toHaveCount(0);
  await app.reload();
  await expect(pinnedHeader).toHaveAttribute("aria-expanded", "false");
  await expect(pagesHeader).toHaveAttribute("aria-expanded", "false");
  await expect(app.sidebar.locator("[data-tree-row]")).toHaveCount(0);
  await app.screenshot("sidebar-headers-collapsed");

  await pagesHeader.click();
  await expect(app.sidebar.locator("[data-tree-row]")).toHaveCount(2);
});

test("in Manual order, undragged pages come first, newest created first, and new sub-pages go below their dragged siblings, oldest first", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({
      pageOrder: { Ranked: 0, "Plans/Dragged": 0 },
    }),
    [CREATED]: created({
      Old: 100,
      Ranked: 150,
      Mid: 200,
      New: 300,
      Plans: 50,
      "Plans/Dragged": 400,
      "Plans/Later": 300,
      "Plans/First": 100,
    }),
    "Old.md": "# Old\n",
    "Ranked.md": "# Ranked\n",
    "Mid.md": "# Mid\n",
    "New.md": "# New\n",
    "Plans.md": "# Plans\n",
    "Plans/Dragged.md": "# Dragged\n",
    "Plans/Later.md": "# Later\n",
    "Plans/First.md": "# First\n",
  });
  await app.expand("Plans");
  await expect
    .poll(() => pageIds(app))
    .toEqual([
      "New",
      "Mid",
      "Old",
      "Plans",
      "Plans/Dragged",
      "Plans/First",
      "Plans/Later",
      "Ranked",
    ]);

  await app.rowMenu("Plans", "New sub-page");
  await expect.poll(() => app.file("Plans/Untitled.md")).toBe("");
  await expect
    .poll(async () =>
      (await pageIds(app)).filter((id) => id?.startsWith("Plans/")),
    )
    .toEqual(["Plans/Dragged", "Plans/First", "Plans/Later", "Plans/Untitled"]);
  await app.screenshot("manual-order-new-sub-page-last");
});

test("pages sort by name, created, and last edited, both ways, and the sort stays after a reload", async ({
  app,
}) => {
  await app.seed({
    [CREATED]: created({ banana: 100, Apple: 300, Cherry: 200 }),
    "banana.md": "# banana\n",
    "Apple.md": "# Apple\n",
    "Cherry.md": "# Cherry\n",
  });
  await app.writeExternally("Cherry.md", "# Cherry\n\nEdited.\n");

  await sortBy(app, "pages", "Name");
  await expect.poll(() => pageIds(app)).toEqual(["Apple", "banana", "Cherry"]);
  await sortBy(app, "pages", "Z to A");
  await expect.poll(() => pageIds(app)).toEqual(["Cherry", "banana", "Apple"]);

  await sortBy(app, "pages", "Created");
  await expect.poll(() => pageIds(app)).toEqual(["Apple", "Cherry", "banana"]);
  await sortBy(app, "pages", "Oldest first");
  await expect.poll(() => pageIds(app)).toEqual(["banana", "Cherry", "Apple"]);

  await sortBy(app, "pages", "Last edited");
  await expect.poll(async () => (await pageIds(app))[0]).toBe("Cherry");
  await app.screenshot("pages-sorted-by-last-edited");

  await sortBy(app, "pages", "Name");
  await app.reload();
  await expect.poll(() => pageIds(app)).toEqual(["Apple", "banana", "Cherry"]);
  await app.sidebar.getByRole("button", { name: "Sort pages" }).click();
  await expect(
    app.page.getByRole("menuitemradio", { name: "Name", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await app.screenshot("pages-sort-menu");
});

test("with a sort other than Manual, a top-level page dropped on another's edge nests under it, and sub-pages still reorder", async ({
  app,
}) => {
  await app.seed({
    "Note 1.md": "# Note 1\n",
    "Note 2.md": "# Note 2\n",
    "Plans.md": "# Plans\n",
    "Plans/A.md": "# A\n",
    "Plans/B.md": "# B\n",
  });
  await sortBy(app, "pages", "Name");
  await app.expand("Plans");

  const { mouse } = app.page;
  const hold = async (source: string, target: string) => {
    const from = await app.row(source).boundingBox();
    const to = await app.row(target).boundingBox();
    if (!from || !to) throw new Error("drag rows are not visible");
    await mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await mouse.down();
    await mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, {
      steps: 3,
    });
    await mouse.move(to.x + to.width / 2, to.y + to.height - 3, { steps: 10 });
  };

  await hold("A", "B");
  await expect(app.row("B").locator("[data-drop-line]")).toHaveAttribute(
    "data-drop-line",
    "after",
  );
  await mouse.up();
  await expect
    .poll(async () => (await app.settings()).pageOrder)
    .toEqual({ "Plans/B": 0, "Plans/A": 1 });

  await hold("Note 2", "Note 1");
  await expect(app.sidebar.locator("[data-drop-line]")).toHaveCount(0);
  await app.screenshot("sorted-top-level-no-drop-line");
  await mouse.up();
  await expect.poll(() => app.fileList()).toContain("Note 1/Note 2.md");
});

test("pinned pages keep the order they were pinned in, and sort by name, created, and last edited", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({ pinnedPageIds: ["Zeta", "Alpha", "Mid"] }),
    [CREATED]: created({ Zeta: 100, Alpha: 300, Mid: 200, Beta: 400 }),
    "Zeta.md": "# Zeta\n",
    "Alpha.md": "# Alpha\n",
    "Mid.md": "# Mid\n",
    "Beta.md": "# Beta\n",
  });
  const rows = pinned(app).locator("[data-pinned-row]");
  await expect(rows).toHaveText(["Zeta", "Alpha", "Mid"]);

  await app.rowMenu("Beta", "Pin");
  await expect(rows).toHaveText(["Zeta", "Alpha", "Mid", "Beta"]);
  const { pinnedAt } = await app.settings();
  expect(Object.keys(pinnedAt ?? {})).toEqual(["Beta"]);

  await sortBy(app, "pinned pages", "Newest first");
  await expect(rows).toHaveText(["Beta", "Mid", "Alpha", "Zeta"]);
  await sortBy(app, "pinned pages", "Name");
  await expect(rows).toHaveText(["Alpha", "Beta", "Mid", "Zeta"]);
  await sortBy(app, "pinned pages", "Created");
  await expect(rows).toHaveText(["Beta", "Alpha", "Mid", "Zeta"]);

  await app.writeExternally("Zeta.md", "# Zeta\n\nEdited.\n");
  await sortBy(app, "pinned pages", "Last edited");
  await expect(rows.first()).toHaveText("Zeta");
  await app.reload();
  await expect(rows.first()).toHaveText("Zeta");
  await app.screenshot("pinned-sorted-by-last-edited");
});

test("a page edited in the editor moves to the top of Last edited without listing the workspace again", async ({
  app,
}) => {
  await app.seed({
    [CREATED]: created({ First: 100, Second: 200 }),
    "First.md": "# First\n\nBody\n",
    "Second.md": "# Second\n\nBody\n",
  });
  await app.writeExternally("Second.md", "# Second\n\nBody again\n");
  await sortBy(app, "pages", "Last edited");
  await expect.poll(() => pageIds(app)).toEqual(["Second", "First"]);
  await app.openRow("First");
  const listed = (await app.calls("list_pages")).length;

  await app.typeAtEnd("Body", " edited");

  await expect.poll(() => pageIds(app)).toEqual(["First", "Second"]);
  expect((await app.calls("list_pages")).length).toBe(listed);
  expect(await app.file("First.md")).toContain("edited");
});

test("when the app fills in created dates after the sidebar loaded, Pages reorders by them", async ({
  app,
}) => {
  await app.seed({
    [CREATED]: created({ Alpha: 100, Beta: 200 }),
    "Alpha.md": "# Alpha\n",
    "Beta.md": "# Beta\n",
  });
  await expect.poll(() => pageIds(app)).toEqual(["Beta", "Alpha"]);

  await app.page.evaluate(
    ([path, text]) => {
      if (window.aetherFake) window.aetherFake.files[path] = text;
    },
    [CREATED, created({ Alpha: 300, Beta: 200 })] as const,
  );
  await app.emit("pages-changed", null);
  await expect.poll(() => pageIds(app)).toEqual(["Alpha", "Beta"]);
  await app.screenshot("pages-reordered-after-backfill");
});
