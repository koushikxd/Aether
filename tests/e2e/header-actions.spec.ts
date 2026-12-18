import { expect, test } from "./app";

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

  await show.click();
  const hide = app.page.getByRole("button", { name: "Hide page actions" });
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  for (const button of [more, find, source]) await expect(button).toBeVisible();

  await app.reload();
  await app.open("Plan");
  await expect(more).toBeVisible();

  await hide.click();
  await expect(more).toBeHidden();
  await expect(show).toBeVisible();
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

  await copyMarkdown.click();
  await expect.poll(() => app.clipboard()).toContain("# Plan");
  await expect(app.page.getByRole("menu")).toHaveCount(0);
  await expect(more).toBeHidden();
});
