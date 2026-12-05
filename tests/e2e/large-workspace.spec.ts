import { expect, test, type AetherApp } from "./app";

function largeWorkspace(): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 1; i <= 33; i++) {
    const parent = `Project ${i}`;
    files[`${parent}.md`] = `# ${parent}\n\nBody`;
    for (let j = 1; j <= 39; j++) {
      files[`${parent}/Task ${i}.${j}.md`] = `# Task ${i}.${j}\n\nBody`;
    }
  }
  return files;
}

async function watchLongTasks(app: AetherApp) {
  await app.page.evaluate(() => {
    const w = window as Window & { longest?: number };
    w.longest = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        w.longest = Math.max(w.longest ?? 0, entry.duration);
      }
    }).observe({ type: "longtask" });
  });
}

async function longestTask(app: AetherApp): Promise<number> {
  return app.page.evaluate(
    () => (window as Window & { longest?: number }).longest ?? 0,
  );
}

test.beforeEach(async ({ app }) => {
  const projects = Array.from({ length: 33 }, (_, i) => `Project ${i + 1}`);
  await app.page.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    ["aether:expandedPages:/fake/workspace", JSON.stringify(projects)] as const,
  );
  await app.seed(largeWorkspace());
  await expect(app.page.locator("[data-page-tree] [role=button]")).toHaveCount(
    1320,
  );
});

test("collapsing a page in a 1,320-page workspace does not stall", async ({
  app,
}) => {
  const row = app.page
    .locator("[data-page-tree] [role=button]")
    .filter({ hasText: /^Project 1$/ });
  await watchLongTasks(app);
  await row.locator("[data-sub-pages-toggle]").click();
  await expect(app.page.locator("[data-page-tree] [role=button]")).toHaveCount(
    1281,
  );
  const longest = await longestTask(app);
  console.log(`collapse: longest task ${longest.toFixed(0)}ms`);
  await app.screenshot("large-workspace-collapsed");
  expect(longest).toBeLessThan(200);
});

test("typing through an autosave in a 1,320-page workspace does not stall", async ({
  app,
}) => {
  await app.open("Project 1/Task 1.1");
  await expect(app.editor.locator("h1")).toHaveText("Task 1.1");
  await app.caretAtEnd("Body");
  await watchLongTasks(app);
  const listed = (await app.calls("list_pages")).length;
  await app.page.keyboard.type(" more words", { delay: 50 });
  await expect
    .poll(() => app.savedMarkdown("Project 1/Task 1.1"))
    .toContain("more words");
  await expect
    .poll(async () => (await app.calls("list_pages")).length)
    .toBeGreaterThan(listed);
  await app.page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  const longest = await longestTask(app);
  console.log(`typing: longest task ${longest.toFixed(0)}ms`);
  await app.screenshot("large-workspace-typed");
  expect(longest).toBeLessThan(200);
});
