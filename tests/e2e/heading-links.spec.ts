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
