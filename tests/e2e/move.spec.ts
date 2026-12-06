import { displayUrl, expect, SETTINGS, test, type AetherApp } from "./app";

async function dragToTopLevel(app: AetherApp, source: string) {
  const from = await app.row(source).boundingBox();
  const area = await app.sidebar.locator("[data-page-list]").boundingBox();
  if (!from || !area) throw new Error("drag rows are not visible");
  const { mouse } = app.page;
  await mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await mouse.down();
  await mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, {
    steps: 3,
  });
  await mouse.move(area.x + area.width / 2, area.y + area.height - 20, {
    steps: 10,
  });
  await mouse.up();
}

test("dropping a pinned page on a sub-page nests it, keeping its image, links and pin", async ({
  app,
}) => {
  await app.seed({
    [SETTINGS]: JSON.stringify({ pinnedPageIds: ["Trip"] }),
    "Trip.md":
      "# Trip\n\n![](assets/beach.png)\n\n[Packing](Lists/Packing.md)\n\nDay one\n",
    "Lists.md": "# Lists\n",
    "Lists/Packing.md": "# Packing\n\n[Back to trip](../Trip.md)\n",
    "Plans.md": "# Plans\n",
    "Plans/Travel.md": "# Travel\n",
    "assets/beach.png": "png",
  });
  await app.expand("Plans");
  await app.row("Trip").click();
  await expect(app.editor.locator("img")).toHaveAttribute(
    "src",
    displayUrl("assets/beach.png"),
  );

  await app.drag("Trip", "Travel");

  await expect.poll(() => app.file("Plans/Travel/Trip.md")).toBeDefined();
  await expect(app.row("Travel")).toHaveAttribute("aria-expanded", "true");
  expect(await app.indent("Trip")).toBeGreaterThan(await app.indent("Travel"));
  await expect(app.editor.locator("img")).toHaveAttribute(
    "src",
    displayUrl("assets/beach.png"),
  );
  await app.typeAtEnd("Day one", " done");
  await expect
    .poll(() => app.savedMarkdown("Plans/Travel/Trip"))
    .toBe(
      "# Trip\n\n![](../../assets/beach.png)\n\n[Packing](../../Lists/Packing.md)\n\nDay one done",
    );
  expect(await app.file("Lists/Packing.md")).toBe(
    "# Packing\n\n[Back to trip](../Plans/Travel/Trip.md)\n",
  );

  expect((await app.settings()).pinnedPageIds).toEqual(["Plans/Travel/Trip"]);
  await app.row("Trip").click({ button: "right" });
  await expect(app.page.getByRole("menuitem", { name: "Unpin" })).toBeVisible();
  await app.page.keyboard.press("Escape");

  await app.expand("Lists");
  await app.row("Packing").click();
  await app.editor.getByRole("link", { name: "Back to trip" }).click();
  await expect(app.editor).toContainText("Day one done");
  await app.screenshot("pinned-page-nested-under-travel");
});

test("the open page reloads when a move rewrites its links", async ({
  app,
}) => {
  await app.seed({
    "Index.md": "# Index\n\n[Trip](Trip.md)\n\nPlans\n",
    "Trip.md": "# Trip\n\nTrip body\n",
    "Plans.md": "# Plans\n",
    "Plans/Travel.md": "# Travel\n",
  });
  await app.row("Index").click();
  await expect(app.editor).toContainText("Plans");

  await app.expand("Plans");
  await app.drag("Trip", "Travel");
  await expect(app.editor.getByRole("link", { name: "Trip" })).toHaveAttribute(
    "href",
    "Plans/Travel/Trip.md",
  );

  await app.typeAtEnd("Plans", " soon");
  await expect
    .poll(() => app.savedMarkdown("Index"))
    .toBe("# Index\n\n[Trip](Plans/Travel/Trip.md)\n\nPlans soon");
  await app.editor.getByRole("link", { name: "Trip" }).click();
  await expect(app.editor).toContainText("Trip body");
  await app.screenshot("index-after-trip-moved");
});

test("dropping a sub-page below the tree moves it to the top level", async ({
  app,
}) => {
  await app.seed({
    "Index.md": "# Index\n\n[Trip](Plans/Travel/Trip.md)\n",
    "Plans.md": "# Plans\n",
    "Plans/Travel.md": "# Travel\n",
    "Plans/Travel/Trip.md": "# Trip\n\nTrip body\n",
  });

  await app.expand("Plans");
  await app.expand("Travel");
  await dragToTopLevel(app, "Trip");

  await expect.poll(() => app.file("Trip.md")).toBe("# Trip\n\nTrip body\n");
  expect(await app.file("Index.md")).toBe("# Index\n\n[Trip](Trip.md)\n");
  expect(await app.indent("Trip")).toBe(await app.indent("Plans"));
  await app.row("Index").click();
  await app.editor.getByRole("link", { name: "Trip" }).click();
  await expect(app.editor).toContainText("Trip body");
  await app.screenshot("sub-page-moved-to-top-level");
});

test("a page dropped on itself, its own sub-page, or its own parent stays put", async ({
  app,
}) => {
  await app.seed({
    "Plans.md": "# Plans\n",
    "Plans/Travel.md": "# Travel\n",
    "Plans/Travel/Trip.md": "# Trip\n",
    "Index.md": "# Index\n",
  });

  await app.expand("Plans");
  await app.expand("Travel");
  await app.drag("Plans", "Travel");
  await app.drag("Plans", "Trip");
  await app.drag("Trip", "Travel");
  await dragToTopLevel(app, "Index");
  await app.drag("Index", "Plans");
  await expect.poll(() => app.file("Plans/Index.md")).toBe("# Index\n");

  expect(await app.fileList()).toEqual([
    "Plans.md",
    "Plans/Index.md",
    "Plans/Travel.md",
    "Plans/Travel/Trip.md",
  ]);
  await expect(app.page.getByText(/Cannot move/)).toHaveCount(0);
  expect(await app.indent("Trip")).toBeGreaterThan(await app.indent("Travel"));
  await app.screenshot("page-dropped-into-itself");
});

test("clicking a relative link to a page opens that page", async ({ app }) => {
  await app.seed({
    "a/Note.md":
      "# Note\n\n[Other note](../Other%20Note.md#part) and [Gone](Gone.md)\n",
    "Other Note.md": "# Other Note\n\nThe other body.\n",
  });
  await app.open("a/Note");
  const popups: string[] = [];
  app.page.on("popup", (popup) => popups.push(popup.url()));

  await app.editor.getByRole("link", { name: "Gone" }).click();
  await expect(
    app.page.getByText('No page at "a/Gone". Fix the link or create the page.'),
  ).toBeVisible();

  await app.editor.getByRole("link", { name: "Other note" }).click();
  await expect(app.editor).toContainText("The other body.");
  expect(popups, "clicking a page link must not open a window").toEqual([]);
  expect(app.page.context().pages()).toHaveLength(1);
  await app.screenshot("internal-link-opened");
});

test("pages whose links could not follow a move are named in a warning", async ({
  app,
}) => {
  await app.seed({ "Index.md": "# Index\n", "Notes/Plan.md": "# Plan\n" });
  await app.open("Index");
  await expect(app.editor.locator("h1")).toHaveText("Index");

  await app.emit("links-not-updated", ["Index", "Notes/Plan"]);

  await expect(
    app.page.getByText(
      "Links in Index and Notes/Plan could not be updated and still point to the old place. Check that their files are not read-only, then fix the links.",
    ),
  ).toBeVisible();
  await app.screenshot("links-not-updated");
});
