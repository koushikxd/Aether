import { expect, test, type AetherApp } from "./app";

const filler = (name: string) =>
  Array.from({ length: 25 }, (_, i) => `${name} line ${i}`).join("\n\n");

const GUIDE = [
  "# Guide",
  "[Jump](#usage)",
  "## Setup",
  filler("First"),
  "## Usage",
  filler("Usage"),
  "## Setup",
  filler("Second"),
].join("\n\n");

const GUIDE_URL = "file:///fake/workspace/Docs/Guide.md";

const heading = (app: AetherApp, name: string, nth = 0) =>
  app.editor.getByRole("heading", { name, exact: true }).nth(nth);

const scrollTop = (app: AetherApp) =>
  app.page.locator("[data-editor-scroll]").evaluate((el) => el.scrollTop);

async function openPage(app: AetherApp, id: string, title: string) {
  await app.open(id);
  await expect(app.editor.locator("h1").first()).toHaveText(title);
}

async function expectAtTop(app: AetherApp, name: string, nth = 0) {
  await expect
    .poll(async () => {
      const [box, view] = await Promise.all([
        heading(app, name, nth).boundingBox(),
        app.page.locator("[data-editor-scroll]").boundingBox(),
      ]);
      const distance = (box?.y ?? -1) - (view?.y ?? 0);
      return distance >= 0 && distance < 60;
    })
    .toBe(true);
}

async function copyHeadingLink(app: AetherApp, name: string, nth = 0) {
  await heading(app, name, nth).hover();
  await app.page.getByRole("button", { name: "Block actions" }).click();
  await app.page
    .getByRole("menuitem", { name: "Copy link to heading" })
    .click();
}

async function paste(app: AetherApp, target: string, text: unknown) {
  await app.page.locator(target).evaluate((el, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", String(value));
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}

async function renameHeading(app: AetherApp, from: string, to: string) {
  await heading(app, from).click();
  await app.page.keyboard.press("End");
  for (const _ of from) await app.page.keyboard.press("Backspace");
  await app.page.keyboard.type(to);
}

test("a link with a heading opens the page at that heading", async ({
  app,
}) => {
  await app.seed({
    "Docs/Guide.md": GUIDE,
    "Home.md":
      "# Home\n\nSee [second](Docs/Guide.md#setup-1) and [lost](Docs/Guide.md#gone).\n",
  });
  await openPage(app, "Home", "Home");
  await app.editor.getByText("second").click();
  await expect(app.editor.locator("h1").first()).toHaveText("Guide");
  await expectAtTop(app, "Setup", 1);

  await openPage(app, "Home", "Home");
  await app.editor.getByText("lost").click();
  await expect(app.editor.locator("h1").first()).toHaveText("Guide");
  await expect.poll(() => scrollTop(app)).toBe(0);
});

test("a link to a heading in the same page scrolls without reading the page again", async ({
  app,
}) => {
  await app.seed({ "Docs/Guide.md": GUIDE });
  await openPage(app, "Docs/Guide", "Guide");
  const reads = (await app.calls("read_page")).length;
  await app.editor.getByText("Jump").click();
  await expectAtTop(app, "Usage");
  expect((await app.calls("read_page")).length).toBe(reads);
});

test("a copied heading link works in the same page, another folder, and the source view", async ({
  app,
}) => {
  await app.seed({
    "Docs/Guide.md": GUIDE,
    "Work/Log.md": "# Log\n\nRead this: \n\nEnd\n",
  });
  await openPage(app, "Docs/Guide", "Guide");
  await copyHeadingLink(app, "Setup", 1);
  await expect
    .poll(() => app.clipboard())
    .toBe(`[Setup](${GUIDE_URL}#setup-1)`);
  const copied = await app.clipboard();

  await app.caretAtEnd("First line 0");
  await paste(app, ".ProseMirror", copied);
  await app.page.keyboard.type(" first");
  await expect
    .poll(() => app.file("Docs/Guide.md"))
    .toContain("First line 0[Setup](#setup-1) first\n");

  await openPage(app, "Work/Log", "Log");
  await app.caretAtEnd("End");
  await paste(app, ".ProseMirror", copied);
  await expect
    .poll(() => app.file("Work/Log.md"))
    .toContain("End[Setup](../Docs/Guide.md#setup-1)");

  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  const source = app.page.locator("[data-editor-scroll] textarea");
  await source.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  });
  await paste(app, "[data-editor-scroll] textarea", copied);
  await expect(source).toHaveValue(
    /End\[Setup\]\(\.\.\/Docs\/Guide\.md#setup-1\)\s*\[Setup\]\(\.\.\/Docs\/Guide\.md#setup-1\)/,
  );
});

test("links follow a renamed heading once the caret leaves it", async ({
  app,
}) => {
  await app.seed({
    "Docs/Guide.md": GUIDE,
    "Home.md":
      "# Home\n\n[Usage](Docs/Guide.md#usage) and [how to](Docs/Guide.md#usage)\n",
  });
  await openPage(app, "Docs/Guide", "Guide");
  await renameHeading(app, "Usage", "Inst");
  await expect.poll(() => app.file("Docs/Guide.md")).toContain("\n## Inst\n");
  expect(await app.calls("rename_headings")).toEqual([]);

  await app.page.keyboard.type("all");
  await app.page.keyboard.press("ArrowDown");
  await expect
    .poll(() => app.file("Home.md"))
    .toBe(
      "# Home\n\n[Install](Docs/Guide.md#install) and [how to](Docs/Guide.md#install)\n",
    );
  await expect
    .poll(() => app.file("Docs/Guide.md"))
    .toContain("[Jump](#install)");
});

test("links survive a heading that is emptied, left, and retyped", async ({
  app,
}) => {
  await app.seed({
    "Docs/Guide.md": GUIDE,
    "Home.md": "# Home\n\n[how to](Docs/Guide.md#usage)\n",
  });
  await openPage(app, "Docs/Guide", "Guide");
  await renameHeading(app, "Usage", "");
  await app.page.keyboard.press("ArrowDown");
  await expect.poll(() => app.file("Docs/Guide.md")).not.toContain("## Usage");
  await app.page.keyboard.press("ArrowUp");
  await app.page.keyboard.type("Install");
  await app.page.keyboard.press("ArrowDown");
  await expect
    .poll(() => app.file("Home.md"))
    .toBe("# Home\n\n[how to](Docs/Guide.md#install)\n");
});

test("a heading renamed right before another page opens still updates its links", async ({
  app,
}) => {
  await app.seed({
    "Docs/Guide.md": GUIDE,
    "Home.md": "# Home\n\n[how to](Docs/Guide.md#usage)\n",
  });
  await openPage(app, "Docs/Guide", "Guide");
  await renameHeading(app, "Usage", "Install");
  await openPage(app, "Home", "Home");
  await expect(app.editor.getByText("how to")).toHaveAttribute(
    "href",
    "Docs/Guide.md#install",
  );
  expect(await app.file("Docs/Guide.md")).toContain("[Jump](#install)");
});

test("a heading renamed in the source view updates its links when the page is left", async ({
  app,
}) => {
  await app.seed({
    "Docs/Guide.md": GUIDE,
    "Home.md": "# Home\n\n[how to](Docs/Guide.md#usage)\n",
  });
  await openPage(app, "Docs/Guide", "Guide");
  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  await app.page
    .locator("[data-editor-scroll] textarea")
    .fill(GUIDE.replace("## Usage", "## Install"));
  await openPage(app, "Home", "Home");
  await expect
    .poll(() => app.file("Home.md"))
    .toBe("# Home\n\n[how to](Docs/Guide.md#install)\n");
  await expect
    .poll(() => app.file("Docs/Guide.md"))
    .toContain("[Jump](#install)");
});

test("an image that loads above a linked heading does not push it away", async ({
  app,
}) => {
  const url = "https://example.com/tall.svg";
  let sendImage: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    sendImage = resolve;
  });
  await app.page.route(url, async (route) => {
    await held;
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="900"/>',
    });
  });
  await app.seed({
    "Guide.md": `# Guide\n\n![tall](${url})\n\n## Setup\n\n${filler("Setup")}\n`,
    "Home.md": "# Home\n\n[how to](Guide.md#setup)\n",
  });
  await openPage(app, "Home", "Home");
  await app.page.addStyleTag({ content: "* { overflow-anchor: none; }" });
  await app.editor.getByText("how to").click();
  await expectAtTop(app, "Setup");
  sendImage?.();
  await expect
    .poll(() =>
      app.editor.locator("img").evaluate((img) => img.clientHeight > 500),
    )
    .toBe(true);
  await expectAtTop(app, "Setup");
});

test("undoing a heading rename brings its links back", async ({ app }) => {
  const home = "# Home\n\n[how to](Docs/Guide.md#usage)\n";
  await app.seed({ "Docs/Guide.md": GUIDE, "Home.md": home });
  await openPage(app, "Docs/Guide", "Guide");
  await renameHeading(app, "Usage", "Install");
  await app.page.keyboard.press("ArrowDown");
  await expect.poll(() => app.file("Home.md")).toContain("#install");
  await expect(async () => {
    await app.page.keyboard.press("ControlOrMeta+z");
    await expect(heading(app, "Usage")).toBeVisible({ timeout: 200 });
  }).toPass();
  await app.page.keyboard.press("ArrowDown");
  await expect.poll(() => app.file("Home.md")).toBe(home);
  await expect
    .poll(() => app.file("Docs/Guide.md"))
    .toContain("[Jump](#usage)");
});
