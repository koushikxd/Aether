import { expect, test, type AetherApp } from "./app";

const NOW = "# Plan\n\nThird draft";
const SECOND =
  "# Plan\n\nSecond draft, see [Home](Home.md) and [Gone](Gone.md)\n\n- [ ] call\n\n```js\nlet a;\n```";
const FIRST = "# Idea\n\nFirst draft";

const VERSIONS = [
  { commit: "b2", file: "Plan.md", title: "Plan", text: SECOND, day: 2 },
  { commit: "a1", file: "Idea.md", title: "Idea", text: FIRST, day: 1 },
];

async function withVersions(app: AetherApp, current = NOW) {
  await app.page.addInitScript((versions) => {
    window.aetherFakeConflicts = { files: [] };
    window.aetherFakeVersions = versions.map(({ day, ...version }) => ({
      ...version,
      committed: Date.UTC(2026, 0, day, 12) / 1000,
    }));
  }, VERSIONS);
  await app.seed({
    "Plan.md": current,
    "Plan/Step.md": "# Step\n",
    "Home.md": "# Home\n",
  });
  await app.open("Plan");
}

const item = (app: AetherApp) =>
  app.page.getByRole("menuitem", { name: /^Page history/ });

const dialog = (app: AetherApp) =>
  app.page.getByRole("alertdialog", { name: "Page history" });

const rows = (app: AetherApp) =>
  dialog(app).getByRole("listitem").getByRole("button");

const reader = (app: AetherApp) =>
  dialog(app).getByLabel("Older version", { exact: true });

async function openHistory(app: AetherApp) {
  await app.showPageActions();
  await app.page.getByRole("button", { name: "More page actions" }).click();
  await item(app).click();
}

test("the page history lists older versions and shows the picked one read-only", async ({
  app,
}) => {
  await withVersions(app);
  await openHistory(app);

  await expect(rows(app)).toHaveText([/Jan 2, 2026/, /Jan 1, 2026.*Idea$/]);
  await expect(reader(app)).toContainText("Second draft");
  await expect(reader(app)).toHaveAttribute("contenteditable", "false");
  await expect(reader(app).getByRole("combobox")).toBeDisabled();

  await rows(app).nth(1).click();
  await expect(reader(app)).toContainText("First draft");
  const copied = app.page.evaluate(
    () =>
      new Promise((done) => {
        document.addEventListener("copy", (e) =>
          done(e.clipboardData?.getData("text/plain")),
        );
      }),
  );
  await reader(app).getByText("First draft").selectText();
  await app.page.keyboard.press("ControlOrMeta+c");
  expect(await copied).toBe("First draft");

  await app.page.keyboard.press("Escape");
  await expect(dialog(app)).toHaveCount(0);
  expect(await app.calls("save_page")).toEqual([]);
});

test("restoring an older version saves it, and undo brings the current text back", async ({
  app,
}) => {
  await withVersions(app, "# Plan\n\n[Step](Plan/Step.md)\n\nThird draft");
  await app.typeAtEnd("Third draft", " typed");
  await openHistory(app);
  await expect(dialog(app)).toContainText("is not in a commit yet");
  await dialog(app).getByRole("button", { name: "Restore" }).click();

  await expect(dialog(app)).toHaveCount(0);
  await expect(app.editor).toContainText("Second draft");
  await expect.poll(() => app.savedMarkdown("Plan")).toBe(SECOND);
  await expect(app.page.getByText(/Delete .*Step/)).toHaveCount(0);

  await app.page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(() => app.savedMarkdown("Plan"))
    .toBe("# Plan\n\n[Step](Plan/Step.md)\n\nThird draft typed");
});

test("a version restored from Markdown source can be undone", async ({
  app,
}) => {
  await withVersions(app);
  await app.showPageActions();
  await app.page.getByRole("button", { name: "View Markdown source" }).click();
  await app.page.locator("textarea").fill(`${NOW} in source`);
  await openHistory(app);
  await dialog(app).getByRole("button", { name: "Restore" }).click();

  await expect.poll(() => app.savedMarkdown("Plan")).toBe(SECOND);
  await app.page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => app.savedMarkdown("Plan")).toBe(`${NOW} in source`);
});

test("undo after leaving a restored page does not touch the next page", async ({
  app,
}) => {
  await withVersions(app);
  await openHistory(app);
  await dialog(app).getByRole("button", { name: "Restore" }).click();
  await expect.poll(() => app.savedMarkdown("Plan")).toBe(SECOND);

  await app.open("Home");
  const heading = app.editor.locator("h1").first();
  await expect(heading).toHaveText("Home");
  await heading.click();
  await app.page.keyboard.press("ControlOrMeta+z");
  await app.page.keyboard.press("End");
  await app.page.keyboard.type(" base");

  await expect(app.editor).toHaveText("Home base");
});

test("a link in an older version opens its page, or says there is none", async ({
  app,
}) => {
  await withVersions(app);
  await openHistory(app);

  await reader(app).getByRole("link", { name: "Gone" }).click();
  await expect(app.page.getByText('No page at "Gone".')).toBeVisible();
  await reader(app).getByRole("link", { name: "Home" }).click();

  await expect(dialog(app)).toHaveCount(0);
  await expect(app.editor.locator("h1").first()).toHaveText("Home");
});

test("without Git the page history says what to turn on", async ({ app }) => {
  await app.seed({ "Plan.md": NOW });
  await app.open("Plan");
  await app.showPageActions();
  await app.page.getByRole("button", { name: "More page actions" }).click();

  await expect(item(app)).toBeDisabled();
  await expect(item(app)).toContainText("Turn on Git");
});
