import { expect, test, type AetherApp } from "./app";

function picker(app: AetherApp) {
  return app.page.locator("[data-move-picker]");
}

function pickerInput(app: AetherApp) {
  return picker(app).getByRole("textbox");
}

async function openPickerFromMenu(app: AetherApp) {
  await app.openMenu();
  await app.menu.getByRole("textbox").fill("Move to");
  await app.page.keyboard.press("Enter");
  await expect(app.menu).toBeHidden();
  await expect(pickerInput(app)).toBeFocused();
}

test("the command menu moves the open page into another page and back to the top level", async ({
  app,
}) => {
  await app.seed({
    "Projects.md": "# Projects\n",
    "Trip.md": "# Trip\n\nDay one\n",
  });
  await app.row("Trip").click();
  await expect(app.editor).toContainText("Day one");

  await openPickerFromMenu(app);
  await app.page.keyboard.type("proj");
  await app.screenshot("picker-filtered");
  await app.page.keyboard.press("Enter");

  await expect(picker(app)).toBeHidden();
  await expect
    .poll(() => app.fileList())
    .toEqual(["Projects.md", "Projects/Trip.md"]);
  await expect(app.row("Projects")).toHaveAttribute("aria-expanded", "true");
  expect(await app.indent("Trip")).toBeGreaterThan(
    await app.indent("Projects"),
  );
  await expect(app.editor).toContainText("Day one");
  await app.screenshot("trip-under-projects");

  // Top level comes first, and the open page followed the move
  await openPickerFromMenu(app);
  await app.page.keyboard.press("Enter");

  await expect.poll(() => app.fileList()).toEqual(["Projects.md", "Trip.md"]);
  await expect(app.row("Trip")).toBeVisible();
  expect(await app.indent("Trip")).toBe(await app.indent("Projects"));
  await expect(app.editor).toContainText("Day one");
  await app.screenshot("trip-back-at-top-level");
});

test("the selection bar moves a multi-selection into a page, one after another", async ({
  app,
}) => {
  await app.seed({
    "Projects.md": "# Projects\n",
    "Alpha.md": "# Alpha\n\nAlpha body\n",
    "Beta.md": "# Beta\n",
  });
  await app.row("Alpha").click();
  await expect(app.editor).toContainText("Alpha body");

  await app.rowMenu("Alpha", "Select multiple");
  await app.row("Beta").click();
  await app.sidebar
    .locator("[data-selection-bar]")
    .getByRole("button", { name: "Move to..." })
    .click();
  await expect(pickerInput(app)).toBeFocused();
  await app.page.keyboard.type("Projects");
  await app.page.keyboard.press("Enter");

  await expect
    .poll(() => app.fileList())
    .toEqual(["Projects.md", "Projects/Alpha.md", "Projects/Beta.md"]);
  const parent = await app.indent("Projects");
  expect(await app.indent("Alpha")).toBeGreaterThan(parent);
  expect(await app.indent("Beta")).toBeGreaterThan(parent);
  await expect(app.editor).toContainText("Alpha body");
  await app.screenshot("alpha-and-beta-under-projects");
});

test("the picker leaves out the page and its sub-pages, and Esc closes it", async ({
  app,
}) => {
  await app.seed({
    "Trip.md": "# Trip\n",
    "Trip/Day one.md": "# Day one\n",
    "Trip/Day one/Morning.md": "# Morning\n",
    "Tripod.md": "# Tripod\n",
    "Projects.md": "# Projects\n",
    "Projects/Ideas.md": "# Ideas\n",
  });
  await app.row("Trip").click();

  await openPickerFromMenu(app);
  const labels = (await picker(app).getByRole("button").allInnerTexts()).map(
    (text) => text.replace(/\s+/g, " ").trim(),
  );
  labels.sort();
  // The open page is top level, so moving it to the top level is a no-op
  expect(labels).toEqual(["Ideas Projects", "Projects", "Tripod"]);
  await app.screenshot("picker-without-trip");

  await app.page.keyboard.type("day");
  await expect(picker(app)).toContainText('No pages match "day".');

  await app.page.keyboard.press("Escape");
  await expect(picker(app)).toBeHidden();
});
