import { expect, test, type AetherApp } from "./app";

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

  const share = app.page.locator('button[aria-label="Copy and export"]');
  await expect(share).toBeHidden();

  await app.page.keyboard.press("ControlOrMeta+Shift+C");
  const menu = app.page.getByRole("menu");
  await expect(
    menu.getByRole("menuitem", { name: "Copy Markdown" }),
  ).toBeVisible();
  await expect(share).toBeVisible();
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
  expect(await driftWhileSliding(app, "Copy and export")).toBeLessThan(1);
  await app.screenshot("header-actions-menu-mid-slide");
  await app.page.keyboard.press("Escape");
  await expect(app.page.getByRole("menu")).toBeHidden();

  await app.page.getByRole("button", { name: "Show page actions" }).click();
  await app.page
    .getByRole("button", { name: "Page info" })
    .dispatchEvent("pointerdown");
  expect(await driftWhileSliding(app, "Page info")).toBeLessThan(1);
});
