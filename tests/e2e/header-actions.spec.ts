import { expect, test, type AetherApp } from "./app";

const PLAN = "# Plan\n\nHello from the fake backend.\n";

test("Find, Markdown source, and the page menu fold behind a chevron that remembers its state", async ({
  app,
}) => {
  await app.seed({ "Plan.md": PLAN });
  await app.open("Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");

  const more = app.page.getByRole("button", { name: "More page actions" });
  const find = app.page.getByRole("button", { name: /^Find in page/ });
  const source = app.page.getByRole("button", {
    name: /^View Markdown source/,
  });
  const show = app.page.getByRole("button", { name: "Show page actions" });
  await expect(show).toHaveAttribute("aria-expanded", "false");
  for (const button of [more, find, source]) await expect(button).toBeHidden();
  for (const gone of ["Page info", "Pin page", "Copy and export"]) {
    await expect(app.page.getByRole("button", { name: gone })).toHaveCount(0);
  }
  await app.screenshot("header-actions-folded");

  await show.click();
  const hide = app.page.getByRole("button", { name: "Hide page actions" });
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  for (const button of [more, find, source]) await expect(button).toBeVisible();
  await app.screenshot("header-actions-open");

  await app.reload();
  await app.open("Plan");
  await expect(more).toBeVisible();

  await hide.click();
  await expect(more).toBeHidden();
  await expect(show).toBeVisible();
});

test("the page menu lists the page's actions with its info at the bottom", async ({
  app,
}) => {
  await app.seed({ "Plan.md": PLAN });
  await app.open("Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");

  await app.showPageActions();
  await app.page.getByRole("button", { name: "More page actions" }).click();
  const menu = app.page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Reveal in sidebar",
    "Pin",
    "Copy and export",
    "New sub-page",
    "Duplicate",
    "Copy file path",
    /^Make private/,
    "Move to...",
    "Delete",
  ]);
  await expect(menu.locator('dt:text-is("Words") + dd')).toHaveText("6");
  await app.screenshot("page-menu");

  await menu.getByRole("menuitem", { name: "Pin", exact: true }).click();
  await expect(
    app.sidebar.getByRole("region", { name: "Pinned" }).getByRole("button"),
  ).toHaveText(["Plan"]);
});

test("the copy and export shortcut opens the page menu on its Copy and export items", async ({
  app,
}) => {
  await app.seed({ "Plan.md": PLAN });
  await app.open("Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");

  const more = app.page.locator('button[aria-label="More page actions"]');
  await expect(more).toBeHidden();

  await app.page.keyboard.press("ControlOrMeta+Shift+C");
  const copyMarkdown = app.page.getByRole("menuitem", {
    name: "Copy Markdown",
  });
  await expect(copyMarkdown).toBeVisible();
  await expect(more).toBeVisible();
  await app.screenshot("header-actions-shortcut-menu");

  await copyMarkdown.click();
  await expect.poll(() => app.clipboard()).toContain("# Plan");
  await expect(app.page.getByRole("menu")).toHaveCount(0);
  await expect(more).toBeHidden();
});

async function driftWhileSliding(app: AetherApp, trigger: string) {
  return app.page.evaluate(
    (label) =>
      new Promise<number>((done) => {
        const button = document.querySelector(`button[aria-label="${label}"]`);
        let drift = 0;
        let first: number | null = null;
        const start = performance.now();
        const sample = () => {
          const menu = document.querySelector('[role="menu"]');
          if (button && menu) {
            const offset =
              menu.getBoundingClientRect().right -
              button.getBoundingClientRect().right;
            first ??= offset;
            drift = Math.max(drift, Math.abs(offset - first));
          }
          if (performance.now() - start < 400) requestAnimationFrame(sample);
          else done(drift);
        };
        requestAnimationFrame(sample);
      }),
    trigger,
  );
}

test("a menu opened while the actions slide in moves with its button", async ({
  app,
}) => {
  await app.seed({ "Plan.md": PLAN });
  await app.open("Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");

  await app.page.keyboard.press("ControlOrMeta+Shift+C");
  expect(await driftWhileSliding(app, "More page actions")).toBeLessThan(1);
  await app.screenshot("header-actions-menu-mid-slide");
  await app.page.keyboard.press("Escape");
  await app.page.keyboard.press("Escape");
  await expect(app.page.getByRole("menu")).toHaveCount(0);

  await app.page.getByRole("button", { name: "Show page actions" }).click();
  await app.page
    .getByRole("button", { name: "More page actions" })
    .dispatchEvent("pointerdown");
  expect(await driftWhileSliding(app, "More page actions")).toBeLessThan(1);
});
