import { expect, test } from "./app";

const PLAN = "# Plan\n\nHello from the fake backend.\n";

test("page actions fold behind a chevron that remembers its state", async ({
  app,
}) => {
  await app.seed({ "Plan.md": PLAN });
  await app.open("Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");

  const info = app.page.getByRole("button", { name: "Page info" });
  const show = app.page.getByRole("button", { name: "Show page actions" });
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await expect(info).toBeHidden();
  await app.screenshot("header-actions-folded");

  await show.click();
  const hide = app.page.getByRole("button", { name: "Hide page actions" });
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  await expect(info).toBeVisible();
  await app.screenshot("header-actions-open");

  await app.reload();
  await app.open("Plan");
  await expect(info).toBeVisible();

  await hide.click();
  await expect(info).toBeHidden();
  await expect(show).toBeVisible();
});

test("the copy and export shortcut unfolds the actions while its menu is open", async ({
  app,
}) => {
  await app.seed({ "Plan.md": PLAN });
  await app.open("Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");

  // By attribute: while the menu is open Radix hides the rest from the role tree
  const share = app.page.locator('button[aria-label="Copy and export"]');
  await expect(share).toBeHidden();

  await app.page.keyboard.press("ControlOrMeta+Shift+C");
  const menu = app.page.getByRole("menu");
  await expect(
    menu.getByRole("menuitem", { name: "Copy Markdown" }),
  ).toBeVisible();
  await expect(share).toBeVisible();
  // The menu hangs below its button, right edges aligned, once the row settles
  await expect
    .poll(async () => {
      const button = await share.boundingBox();
      const box = await menu.boundingBox();
      return Math.abs(box!.x + box!.width - (button!.x + button!.width));
    })
    .toBeLessThan(1);
  await app.screenshot("header-actions-shortcut-menu");

  await app.page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(share).toBeHidden();
});
