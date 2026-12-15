import { expect, SETTINGS, test, type AetherApp } from "./app";

const JOBS = "Jobs Hunting";
const OSS = `${JOBS}/Contributing to OSS`;

const FILES = {
  [`${JOBS}.md`]: "# Jobs Hunting\n\nJobs body.\n",
  [`${JOBS}/Cold mail.md`]: "# Cold mail\n\nCold mail body.\n",
  [`${JOBS}/Search 2.0.md`]: "# Search 2.0\n\nSearch body.\n",
  [`${JOBS}/Search 2.0/Boards.md`]: "# Boards\n\nBoards body.\n",
  [`${OSS}.md`]: "# Contributing to OSS\n\nOSS body.\n",
  [`${OSS}/Mem0.md`]: "# Mem0\n\nMem0 body.\n",
  [`${JOBS}/Intro.md`]: "# Intro\n\nIntro body.\n",
  "Reading.md": "# Reading\n\nReading body.\n",
  [SETTINGS]: JSON.stringify({
    pageOrder: {
      [`${JOBS}/Cold mail`]: 0,
      [`${JOBS}/Search 2.0`]: 1,
      [OSS]: 2,
      [`${JOBS}/Intro`]: 3,
      [JOBS]: 0,
      Reading: 1,
    },
  }),
};

const DEEP = "One/Two/Three/Four/Five/Six";
const DEEP_FILES = Object.fromEntries(
  DEEP.split("/").map((name, i, parts) => [
    `${parts.slice(0, i + 1).join("/")}.md`,
    `# ${name}\n\n${name} body.\n`,
  ]),
);

function crumbs(app: AetherApp) {
  return app.page.getByRole("navigation", { name: "Breadcrumb" });
}

function crumb(app: AetherApp, name: string) {
  return crumbs(app).getByRole("button", { name, exact: true });
}

const title = (app: AetherApp) => app.editor.locator("h1").first();

test("breadcrumbs show the page's path; a click opens a parent, Cmd+click opens it in a new tab", async ({
  app,
}) => {
  await app.seed(FILES);
  await app.open(`${OSS}/Mem0`);
  await expect(title(app)).toHaveText("Mem0");

  await expect(crumbs(app).getByRole("button")).toHaveText([
    JOBS,
    "Contributing to OSS",
    "Mem0",
  ]);
  await expect(crumb(app, "Mem0")).toHaveAttribute("aria-current", "page");

  await crumb(app, JOBS).click({ modifiers: ["ControlOrMeta"] });
  await expect(title(app)).toHaveText(JOBS);
  await expect(app.page.getByRole("tab")).toHaveText(["Mem0", JOBS]);

  await app.page.getByRole("tab", { name: "Mem0" }).click();
  await expect(title(app)).toHaveText("Mem0");
  await crumb(app, "Contributing to OSS").click();
  await expect(title(app)).toHaveText("Contributing to OSS");
  await expect(app.page.getByRole("tab")).toHaveText([
    "Contributing to OSS",
    JOBS,
  ]);
});

test("hovering a crumb lists its siblings with it marked; a page's > lists its sub-pages", async ({
  app,
}) => {
  await app.seed(FILES);
  await app.open(`${OSS}/Mem0`);
  await expect(title(app)).toHaveText("Mem0");

  await crumb(app, "Contributing to OSS").hover();
  const menu = app.page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Cold mail",
    "Search 2.0",
    "Contributing to OSS",
    "Intro",
  ]);
  await expect(
    menu.getByRole("menuitem", { name: "Contributing to OSS" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    menu.getByRole("menuitem", { name: "Search 2.0" }),
  ).toHaveAttribute("aria-haspopup", "menu");
  await expect(
    menu.getByRole("menuitem", { name: "Cold mail" }),
  ).not.toHaveAttribute("aria-haspopup", "menu");

  await menu.getByRole("menuitem", { name: "Search 2.0" }).hover();
  const boards = app.page.getByRole("menuitem", { name: "Boards" });
  await expect(boards).toBeVisible();
  await boards.click();
  await expect(title(app)).toHaveText("Boards");
  await expect(app.page.getByRole("menu")).toBeHidden();
  await expect(crumbs(app).getByRole("button")).toHaveText([
    JOBS,
    "Search 2.0",
    "Boards",
  ]);
});

test("the popover closes when the pointer leaves it, and clicking a sibling opens it", async ({
  app,
}) => {
  await app.seed(FILES);
  await app.open(`${OSS}/Mem0`);
  await expect(title(app)).toHaveText("Mem0");

  await crumb(app, "Contributing to OSS").hover();
  const menu = app.page.getByRole("menu");
  await expect(menu).toBeVisible();
  await app.page.mouse.move(5, 600);
  await expect(menu).toBeHidden();

  await crumb(app, "Contributing to OSS").hover();
  await menu.getByRole("menuitem", { name: "Intro" }).click();
  await expect(title(app)).toHaveText("Intro");
});

test("the top crumb opens no menu on hover; a click opens its page, and a click on its own page reveals it in the sidebar", async ({
  app,
}) => {
  await app.seed(FILES);
  await app.open(`${OSS}/Mem0`);
  await expect(title(app)).toHaveText("Mem0");

  await crumb(app, JOBS).hover();
  await app.page.waitForTimeout(600);
  await expect(app.page.getByRole("menu")).toBeHidden();

  await crumb(app, JOBS).click();
  await expect(title(app)).toHaveText(JOBS);
  await expect(crumbs(app).getByRole("button")).toHaveText([JOBS]);

  await app.page.keyboard.press("ControlOrMeta+\\");
  await expect(app.sidebar).toBeHidden();
  await crumb(app, JOBS).click();
  await expect(app.sidebar).toBeVisible();
  await expect(app.row(JOBS)).toBeInViewport({ ratio: 1 });
  await expect(title(app)).toHaveText(JOBS);
  await expect(app.page.getByRole("menu")).toBeHidden();
});

test("a deep path collapses its middle into …, which lists the hidden parents", async ({
  app,
}) => {
  await app.seed(DEEP_FILES);
  await app.open(DEEP);
  await expect(title(app)).toHaveText("Six");

  await expect(crumbs(app).getByRole("button")).toHaveText([
    "One",
    "…",
    "Five",
    "Six",
  ]);

  await crumbs(app)
    .getByRole("button", { name: "Show hidden parent pages" })
    .hover();
  const menu = app.page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText(["Two", "Three", "Four"]);
  await menu.getByRole("menuitem", { name: "Three" }).click();
  await expect(title(app)).toHaveText("Three");
  await expect(crumbs(app).getByRole("button")).toHaveText([
    "One",
    "Two",
    "Three",
  ]);
});

test("the crumbs and page actions share a row under the tabs, and the title starts 48px below it", async ({
  app,
}) => {
  await app.seed(FILES);
  await app.open(`${OSS}/Mem0`);
  await expect(title(app)).toHaveText("Mem0");

  const row = app.page.locator("[data-page-bar]");
  const strip = await app.page
    .getByRole("tablist", { name: "Open pages" })
    .boundingBox();
  const bar = await row.boundingBox();
  if (!strip || !bar) throw new Error("The header is not laid out");
  expect(bar.y).toBeGreaterThanOrEqual(strip.y + strip.height);
  await expect(
    row.getByRole("navigation", { name: "Breadcrumb" }),
  ).toBeVisible();
  await expect(
    row.getByRole("button", { name: /^(Show|Hide) page actions$/ }),
  ).toBeVisible();

  const gap = await app.editor.evaluate(
    (editor) => getComputedStyle(editor).paddingTop,
  );
  expect(gap).toBe("48px");
});

test("focus mode hides the breadcrumb row", async ({ app }) => {
  await app.seed(FILES);
  await app.open(`${OSS}/Mem0`);
  await expect(title(app)).toHaveText("Mem0");
  await expect(crumbs(app)).toBeVisible();
  await app.page.keyboard.press("ControlOrMeta+Shift+Enter");
  await expect(app.page.locator("[data-page-bar]")).toHaveCSS("opacity", "0");
});

test("a title with && reads the same in the breadcrumbs, the tab, and the sidebar", async ({
  app,
}) => {
  await app.seed({ "Page.md": "# Gradients &amp;&amp; Colors\n" });
  await app.open("Page");

  const name = "Gradients && Colors";
  await expect(app.editor.locator("h1")).toHaveText(name);
  await expect(
    app.page.getByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveText(name);
  await expect(app.page.getByRole("tab", { name })).toBeVisible();
  await expect(app.row(name)).toBeVisible();
});
