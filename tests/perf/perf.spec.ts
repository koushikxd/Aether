import { expect, test, type AetherApp } from "../e2e/app";

const SIZES = [2_000, 10_000];
const BIG = ["Spec 0", "Spec 1", "Spec 2"];

const BUDGET = {
  openCached: 50,
  openUncached: 150,
  menuKeystroke: 30,
  longTask: 50,
};

const WORDS = [
  "plan",
  "review",
  "launch",
  "budget",
  "design",
  "notes",
  "meeting",
  "draft",
  "ship",
  "market",
  "roadmap",
  "hiring",
  "travel",
  "garden",
  "recipe",
  "invoice",
];

function paragraph(seed: number): string {
  return Array.from(
    { length: 60 },
    (_, i) => WORDS[(seed * 7 + i * 3) % WORDS.length],
  ).join(" ");
}

function workspace(pages: number): Record<string, string> {
  const files: Record<string, string> = {
    ".aether/settings.json": JSON.stringify({ pinnedPageIds: BIG }),
  };
  for (let p = 0; p < pages / 20; p++) {
    files[`Project ${p}.md`] = `# Project ${p}\n\n${paragraph(p)}\n`;
    for (let c = 0; c < 19; c++) {
      files[`Project ${p}/Task ${p}.${c}.md`] =
        `# Task ${p}.${c}\n\n${paragraph(p + c)}\n\n${paragraph(c)}\n`;
    }
  }
  BIG.forEach((title, n) => {
    const body = Array.from({ length: 80 }, (_, i) => paragraph(n + i)).join(
      "\n\n",
    );
    files[`${title}.md`] = `# ${title}\n\n${body}\n`;
  });
  return files;
}

function projects(pages: number): string[] {
  return Array.from({ length: pages / 20 }, (_, p) => `Project ${p}`);
}

type PerfWindow = Window & {
  longest?: number;
  firstRowAt?: number;
  perfDone?: Promise<number>;
};

async function watchLongTasks(app: AetherApp) {
  await app.page.evaluate(() => {
    const w = window as PerfWindow;
    w.longest = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        w.longest = Math.max(w.longest ?? 0, entry.duration);
      }
    }).observe({ type: "longtask" });
  });
}

async function longestTask(app: AetherApp): Promise<number> {
  return app.page.evaluate(() => (window as PerfWindow).longest ?? 0);
}

async function timeUntil(
  app: AetherApp,
  start: "click" | "keydown",
  done: { selector: string; text: string; exact: boolean; gone?: string },
  act: () => Promise<void>,
): Promise<number> {
  await app.page.evaluate(
    ({ trigger, selector, text, exact, gone }) => {
      const shows = () => {
        const shown = [...document.querySelectorAll(selector)].map(
          (el) => el.textContent ?? "",
        );
        return (
          shown.some((t) => (exact ? t === text : t.includes(text))) &&
          (!gone || !shown.some((t) => t.includes(gone)))
        );
      };
      (window as PerfWindow).perfDone = new Promise((resolve) => {
        document.addEventListener(
          trigger,
          () => {
            const began = performance.now();
            const observer = new MutationObserver(() => {
              if (!shows()) return;
              observer.disconnect();
              resolve(performance.now() - began);
            });
            observer.observe(document.body, {
              subtree: true,
              childList: true,
              characterData: true,
            });
          },
          { capture: true, once: true },
        );
      });
    },
    { trigger: start, gone: "", ...done },
  );
  await act();
  return app.page.evaluate(() => (window as PerfWindow).perfDone ?? -1);
}

function record(name: string, ms: number) {
  const rounded = Math.round(ms * 10) / 10;
  console.log(`${name}: ${rounded} ms`);
  test
    .info()
    .annotations.push({ type: "perf", description: `${name}=${rounded}` });
}

test.describe.configure({ timeout: 180_000 });

for (const size of SIZES) {
  test.describe(`${size} pages`, () => {
    test.beforeEach(async ({ app }) => {
      await app.page.addInitScript(
        ([key, value]) => {
          localStorage.setItem(key, value);
          const w = window as PerfWindow;
          new MutationObserver((_, observer) => {
            if (document.querySelector("[data-page-tree] [role=button]")) {
              w.firstRowAt = performance.now();
              observer.disconnect();
            }
          }).observe(document, { subtree: true, childList: true });
        },
        [
          "aether:expandedPages:/fake/workspace",
          JSON.stringify(projects(size)),
        ] as const,
      );
      await app.seed(workspace(size));
      await expect(
        app.sidebar.locator("[data-page-tree] [role=button]").first(),
      ).toBeVisible({ timeout: 120_000 });
    });

    test("boot, page opens, and the command menu", async ({ app }) => {
      record(
        `boot to first sidebar row, all expanded (${size})`,
        await app.page.evaluate(() => (window as PerfWindow).firstRowAt ?? -1),
      );

      const pinned = (title: string) =>
        app.sidebar
          .locator("section[aria-label=Pinned]")
          .getByRole("button", { name: title, exact: true });
      const open = (title: string) =>
        timeUntil(
          app,
          "click",
          { selector: ".ProseMirror h1", text: title, exact: true },
          () => pinned(title).click(),
        );

      const uncached = await open("Spec 0");
      await open("Spec 1");
      const cached = await open("Spec 0");
      record(`open 50 KB page, first time (${size})`, uncached);
      record(`open 50 KB page, again (${size})`, cached);

      await app.openMenu();
      await app.page.keyboard.type("Task 7.1");
      const keystroke = await timeUntil(
        app,
        "keydown",
        {
          selector: "[data-command-menu] [data-index]",
          text: "Task 7.12",
          exact: false,
          gone: "Task 7.10",
        },
        () => app.page.keyboard.type("2"),
      );
      record(`command menu keystroke to results (${size})`, keystroke);
      await app.screenshot(`perf-menu-${size}`);

      expect.soft(uncached).toBeLessThan(BUDGET.openUncached);
      expect.soft(cached).toBeLessThan(BUDGET.openCached);
      expect.soft(keystroke).toBeLessThan(BUDGET.menuKeystroke);
    });

    test("scrolling the sidebar and typing through an autosave", async ({
      app,
    }) => {
      const scroller = app.sidebar.locator("[data-page-list]").locator("..");
      await watchLongTasks(app);
      for (let step = 1; step <= 20; step++) {
        await scroller.evaluate((el, at) => {
          el.scrollTop = (el.scrollHeight * at) / 20;
          return new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          );
        }, step);
      }
      const scrolling = await longestTask(app);
      record(`sidebar scroll, longest task (${size})`, scrolling);
      await app.screenshot(`perf-scrolled-${size}`);

      await app.open("Project 1/Task 1.1");
      await expect(app.editor.locator("h1")).toHaveText("Task 1.1");
      await app.caretAtEnd(paragraph(1));
      await watchLongTasks(app);
      await app.page.keyboard.type(" more words", { delay: 50 });
      await expect
        .poll(() => app.savedMarkdown("Project 1/Task 1.1"), {
          timeout: 30_000,
        })
        .toContain("more words");
      await app.page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      );
      const typing = await longestTask(app);
      record(`typing through an autosave, longest task (${size})`, typing);

      expect.soft(scrolling).toBeLessThan(BUDGET.longTask);
      expect.soft(typing).toBeLessThan(BUDGET.longTask);
    });
  });
}
