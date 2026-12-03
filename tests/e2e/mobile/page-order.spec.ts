import type { Locator } from "@playwright/test";
import { expect, SETTINGS, test, type AetherApp } from "../app";

const FILES = {
  [SETTINGS]: JSON.stringify({
    pageOrder: { "Note 1": 0, "Note 2": 1, "Note 3": 2 },
  }),
  "Note 1.md": "# Note 1\n",
  "Note 2.md": "# Note 2\n",
  "Note 3.md": "# Note 3\n",
};

const pages = (app: AetherApp) =>
  app.page.getByRole("list", { name: "Pages", exact: true });
const row = (app: AetherApp, name: string) =>
  pages(app).getByRole("button", { name, exact: true });
const rowTitles = (app: AetherApp) =>
  pages(app).getByRole("button").allInnerTexts();

/**
 * Puts a finger on `source`, holds it there for `holdMs`, then slides it onto
 * the bottom half of `target` and keeps it there. Returns a function that
 * lifts the finger. Real touch events, through the DevTools protocol:
 * Playwright's touchscreen only taps.
 */
async function touchDrag(
  app: AetherApp,
  source: Locator,
  target: Locator,
  holdMs: number,
) {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("drag rows are not visible");
  const cdp = await app.page.context().newCDPSession(app.page);
  const touch = (type: "touchStart" | "touchMove", x: number, y: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [{ x, y }] });

  const x = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  const endY = to.y + to.height * 0.75;
  await touch("touchStart", x, startY);
  // The press itself is what is being tested
  if (holdMs > 0) await app.page.waitForTimeout(holdMs);
  for (let step = 1; step <= 10; step++) {
    await touch("touchMove", x, startY + ((endY - startY) * step) / 10);
  }
  return () =>
    cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("holding a page and dragging it onto the lower half of another puts it below that page", async ({
  app,
}) => {
  await app.seed(FILES);
  await expect
    .poll(() => rowTitles(app))
    .toEqual(["Note 1", "Note 2", "Note 3"]);

  const lift = await touchDrag(
    app,
    row(app, "Note 1"),
    row(app, "Note 2"),
    500,
  );
  await expect(
    pages(app)
      .locator("li", {
        has: app.page.getByRole("button", { name: "Note 2", exact: true }),
      })
      .locator("[data-drop-line]"),
  ).toHaveAttribute("data-drop-line", "after");
  await app.screenshot("phone-drop-line-below-note-2");
  await lift();

  await expect
    .poll(() => rowTitles(app))
    .toEqual(["Note 2", "Note 1", "Note 3"]);
  expect((await app.settings()).pageOrder).toEqual({
    "Note 2": 0,
    "Note 1": 1,
    "Note 3": 2,
  });
  await expect(pages(app).locator("[data-drop-line]")).toHaveCount(0);
  // Letting go is not a tap: home stays
  await expect(pages(app)).toBeInViewport();
  await app.screenshot("phone-note-2-on-top");
});

test("a quick swipe over the pages moves none of them", async ({ app }) => {
  await app.seed(FILES);
  await expect
    .poll(() => rowTitles(app))
    .toEqual(["Note 1", "Note 2", "Note 3"]);

  const lift = await touchDrag(app, row(app, "Note 1"), row(app, "Note 2"), 0);
  await expect(pages(app).locator("[data-drop-line]")).toHaveCount(0);
  await lift();

  await expect(pages(app)).toBeInViewport();
  expect(await rowTitles(app)).toEqual(["Note 1", "Note 2", "Note 3"]);
  expect((await app.settings()).pageOrder).toEqual({
    "Note 1": 0,
    "Note 2": 1,
    "Note 3": 2,
  });
});
