import { expect, test, type AetherApp } from "./app";

function largeWorkspace(): Record<string, string> {
  const files: Record<string, string> = {};
  const created: string[] = [];
  for (let i = 1; i <= 33; i++) {
    const parent = `Project ${i}`;
    files[`${parent}.md`] = `# ${parent}\n\nBody`;
    created.push(`${1000 - i}\t${parent}\n`);
    for (let j = 1; j <= 39; j++) {
      files[`${parent}/Task ${i}.${j}.md`] = `# Task ${i}.${j}\n\nBody`;
      created.push(`${j}\t${parent}/Task ${i}.${j}\n`);
    }
  }
  files[".aether/created.tsv"] = created.join("");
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
  await expect(app.row("Project 1")).toBeVisible();
});

function rendered(app: AetherApp) {
  return app.page.locator("[data-page-tree] [role=button]").count();
}

function scroller(app: AetherApp) {
  return app.sidebar.locator("[data-page-list]").locator("..");
}

test("a 1,320-row tree renders only the rows near the viewport but scrolls the full height", async ({
  app,
}) => {
  expect(await rendered(app)).toBeLessThan(100);
  const { scrollHeight, rowHeight } = await scroller(app).evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    rowHeight:
      el.querySelector("[data-tree-row]")?.getBoundingClientRect().height ?? 0,
  }));
  expect(scrollHeight).toBeGreaterThan(rowHeight * 1320);

  await scroller(app).evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect.poll(() => rendered(app)).toBeLessThan(100);
  await expect(
    app.page.locator("[data-page-tree] [role=button]").last(),
  ).toBeInViewport();
  await app.screenshot("large-workspace-scrolled-to-end");
});

test("stepping up from the first row selects the last row and scrolls it into view", async ({
  app,
}) => {
  await app.openRow("Project 1");

  await app.page.keyboard.press("ArrowUp");
  await expect(app.editor.locator("h1")).toHaveText("Task 33.39");
  await expect(app.row("Task 33.39")).toBeInViewport();
  expect(
    await scroller(app).evaluate(
      (el) => el.scrollHeight - el.scrollTop - el.clientHeight,
    ),
  ).toBeLessThan(80);
  await app.screenshot("large-workspace-stepped-to-last");
});

test("revealing a page deep in a 1,320-row tree scrolls its row into view and flashes it", async ({
  app,
}) => {
  await app.open("Project 33/Task 33.39");
  await expect(app.editor.locator("h1")).toHaveText("Task 33.39");
  await app.showPageActions();
  await app.page.getByRole("button", { name: "More page actions" }).click();
  await app.page
    .getByRole("menuitem", { name: "Reveal in sidebar", exact: true })
    .click();
  await expect(app.row("Task 33.39")).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      app.row("Task 33.39").evaluate((row) => row.getAnimations().length),
    )
    .toBeGreaterThan(0);
});

test("collapsing a page in a 1,320-page workspace does not stall", async ({
  app,
}) => {
  const row = app.row("Project 1");
  await watchLongTasks(app);
  await row.locator("[data-sub-pages-toggle]").click();
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await expect(app.row("Task 1.1")).toHaveCount(0);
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
  await app.page.keyboard.type(" more words", { delay: 50 });
  await expect
    .poll(() => app.savedMarkdown("Project 1/Task 1.1"))
    .toContain("more words");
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
