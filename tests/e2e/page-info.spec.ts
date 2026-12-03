import type { Locator } from "@playwright/test";
import { expect, test, type AetherApp } from "./app";

const PLAN = "# Plan\n\nHello from the fake backend.\n";

async function openInfo(app: AetherApp) {
  await app.showPageActions();
  await app.page.getByRole("button", { name: "Page info" }).click();
  return app.page.getByRole("menu");
}

function field(panel: Locator, label: string) {
  return panel.locator(`dt:text-is("${label}") + dd`);
}

test("info panel shows modified, created, counts, and the relative path", async ({
  app,
}) => {
  await app.seed({ "Projects/Plan.md": PLAN });
  await app.open("Projects/Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");

  const panel = await openInfo(app);
  // The seeded file was last written when the test began
  await expect(field(panel, "Last modified")).toContainText(
    String(new Date().getFullYear()),
  );
  // The fake reports 2026-03-15 12:00 UTC.
  await expect(field(panel, "Created")).toContainText("Mar 15, 2026");
  // "Plan" + "Hello from the fake backend."
  await expect(field(panel, "Words")).toHaveText("6");
  await expect(field(panel, "Characters")).toHaveText("32");
  const path = panel.getByRole("menuitem", { name: "Projects/Plan.md" });
  await expect(path).toBeVisible();
  await app.screenshot("page-info-panel");

  await path.click();
  await expect(app.page.getByText("File path copied")).toBeVisible();
  // Shown relative to the workspace, copied whole
  expect(await app.clipboard()).toBe("/fake/workspace/Projects/Plan.md");
  await expect(panel).toBeHidden();
});

test("the panel's rows stay put when the created date arrives", async ({
  app,
}) => {
  await app.seed({ "Projects/Plan.md": PLAN });
  await app.open("Projects/Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");
  await app.hold("get_page_info");

  const panel = await openInfo(app);
  const path = panel.getByRole("menuitem", { name: "Projects/Plan.md" });
  await expect(path).toBeVisible();
  const before = await path.boundingBox();

  await app.release("get_page_info");
  await expect(field(panel, "Created")).toContainText("Mar 15, 2026");
  expect(await path.boundingBox()).toEqual(before);
  await app.screenshot("page-info-created-arrived");
});

test("word and character counts follow edits", async ({ app }) => {
  await app.seed({ "Projects/Plan.md": PLAN });
  await app.open("Projects/Plan");
  await app.typeAtEnd("Hello from the fake backend.", " Two more");

  const panel = await openInfo(app);
  await expect(field(panel, "Words")).toHaveText("8");
  await expect(field(panel, "Characters")).toHaveText("41");
  await app.screenshot("page-info-counts-after-typing");
});

test("created row is hidden when the platform has no birth time", async ({
  app,
}) => {
  await app.seed({ "Projects/Plan.md": PLAN });
  await app.page.evaluate(() => {
    if (window.aetherFake) window.aetherFake.pageCreated = null;
  });
  await app.open("Projects/Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");

  const panel = await openInfo(app);
  await expect(field(panel, "Words")).toHaveText("6");
  await expect(panel.locator("dt")).toHaveText([
    "Last modified",
    "Words",
    "Characters",
  ]);
  await app.screenshot("page-info-no-created");
});

test("switching tabs closes the info panel", async ({ app }) => {
  await app.seed({ "Plan.md": PLAN, "Other.md": "# Other\n\nOther body.\n" });
  await app.open("Plan");
  await expect(app.editor).toContainText("Hello from the fake backend.");
  await app.page.keyboard.press("ControlOrMeta+t");
  await app.menu.getByRole("textbox").fill("Other");
  await expect(app.menu.getByRole("button").first()).toContainText("Other");
  await app.page.keyboard.press("Enter");
  await expect(app.editor).toContainText("Other body.");

  const panel = await openInfo(app);
  await expect(field(panel, "Words")).toHaveText("3");
  await app.page.keyboard.press("ControlOrMeta+1");
  await expect(app.editor).toContainText("Hello from the fake backend.");
  await expect(panel).toBeHidden();
});
