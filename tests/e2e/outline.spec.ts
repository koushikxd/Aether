import { expect, SETTINGS, test, type AetherApp } from "./app";

const filler = (name: string) =>
  Array.from({ length: 20 }, (_, i) => `${name} line ${i}`).join("\n\n");

const GUIDE = [
  "# Guide",
  "Intro",
  "## Setup",
  filler("Setup"),
  "### Install",
  filler("Install"),
  "## Usage",
  filler("Usage"),
  "## Notes",
  "Short notes",
  "## Credits",
  "Short credits",
].join("\n\n");

const outline = (app: AetherApp) =>
  app.page.getByRole("navigation", { name: "Outline" });

const items = (app: AetherApp) =>
  outline(app).getByRole("listitem").getByRole("button");

const current = (app: AetherApp) =>
  outline(app).locator('[aria-current="location"]');

const heading = (app: AetherApp, name: string) =>
  app.editor.getByRole("heading", { name, exact: true });

async function openPage(app: AetherApp, id: string) {
  await app.open(id);
  await expect(app.editor.locator("h1").first()).toHaveText(id);
}

async function openOutline(app: AetherApp) {
  await outline(app).getByRole("button", { name: "Show outline" }).hover();
  await expect(items(app).first()).toBeVisible();
}

async function distanceFromTop(app: AetherApp, name: string) {
  const [box, view] = await Promise.all([
    heading(app, name).boundingBox(),
    app.page.locator("[data-editor-scroll]").boundingBox(),
  ]);
  return (box?.y ?? 0) - (view?.y ?? 0);
}

test("the outline lists the page's sections by level, and a click scrolls to one", async ({
  app,
}) => {
  await app.seed({ "Guide.md": GUIDE });
  await openPage(app, "Guide");
  await openOutline(app);
  await expect(items(app)).toHaveText([
    "Setup",
    "Install",
    "Usage",
    "Notes",
    "Credits",
  ]);
  const textStart = (name: string) =>
    outline(app)
      .getByText(name, { exact: true })
      .evaluate((el) => el.getBoundingClientRect().left);
  expect(await textStart("Install")).toBeGreaterThan(await textStart("Setup"));
  expect(await textStart("Usage")).toBe(await textStart("Setup"));

  await items(app).getByText("Usage").click();
  await expect(current(app)).toHaveText("Usage");
  const distance = await distanceFromTop(app, "Usage");
  expect(distance).toBeGreaterThanOrEqual(0);
  expect(distance).toBeLessThan(60);
  expect(await app.file("Guide.md")).toBe(GUIDE);
});

test("a click lands on the section when the interface is zoomed in", async ({
  app,
}) => {
  await app.seed({
    "Guide.md": GUIDE,
    [SETTINGS]: JSON.stringify({ interfaceZoom: 1.4 }),
  });
  await openPage(app, "Guide");
  await openOutline(app);
  await items(app).getByText("Usage").click();
  const distance = await distanceFromTop(app, "Usage");
  expect(distance).toBeGreaterThanOrEqual(0);
  expect(distance).toBeLessThan(60);
});

test("the outline marks the section in view while the page scrolls", async ({
  app,
}) => {
  await app.seed({ "Guide.md": GUIDE });
  await openPage(app, "Guide");
  await openOutline(app);
  await expect(current(app)).toHaveText("Setup");

  const scroller = app.page.locator("[data-editor-scroll]");
  await app.editor
    .getByText("Install line 10", { exact: true })
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  await expect(current(app)).toHaveText("Install");

  await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(current(app)).toHaveText("Credits");
});

test("a section too close to the end to reach the top is marked once picked", async ({
  app,
}) => {
  await app.seed({ "Guide.md": GUIDE });
  await openPage(app, "Guide");
  await openOutline(app);
  await items(app).getByText("Notes").click();
  await expect(heading(app, "Notes")).toBeInViewport();
  await expect(current(app)).toHaveText("Notes");
});

test("the outline follows headings as they are typed, and needs two of them", async ({
  app,
}) => {
  await app.seed({ "Note.md": "# Note\n\n## First\n\nBody" });
  await openPage(app, "Note");
  await app.caretAtEnd("Body");
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("## ");
  await expect(app.editor.locator("h2")).toHaveCount(2);
  await expect(outline(app)).toHaveCount(0);

  await app.page.keyboard.type("Second");
  await openOutline(app);
  await expect(items(app)).toHaveText(["First", "Second"]);

  await app.page.keyboard.type(" part");
  await expect(items(app)).toHaveText(["First", "Second part"]);
});

test("a section inside a closed toggle opens the toggle", async ({ app }) => {
  await app.seed({
    "Note.md": `# Note\n\n## First\n\n${filler("First")}\n\n<details><summary>More</summary>\n\n## Hidden\n\nInside\n\n</details>\n\n${filler("Last")}`,
  });
  await openPage(app, "Note");
  const hidden = app.editor.locator("h2", { hasText: "Hidden" });
  await expect(hidden).toBeHidden();

  await openOutline(app);
  await items(app).getByText("Hidden").click();
  await expect(hidden).toBeInViewport();
  await expect(current(app)).toHaveText("Hidden");
});

test("focus mode and the Markdown source hide the outline", async ({ app }) => {
  await app.seed({ "Guide.md": GUIDE });
  await openPage(app, "Guide");
  await expect(outline(app)).toHaveCount(1);

  await app.page.keyboard.press("ControlOrMeta+Shift+Enter");
  await expect(outline(app)).toHaveCount(0);
  await app.page.keyboard.press("ControlOrMeta+Shift+Enter");
  await expect(outline(app)).toHaveCount(1);

  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  await expect(app.page.locator("textarea")).toBeVisible();
  await expect(outline(app)).toHaveCount(0);
});
