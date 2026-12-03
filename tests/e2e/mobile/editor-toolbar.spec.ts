import { displayUrl, expect, test, type AetherApp } from "../app";

const FILES = {
  "Inbox.md":
    "# Inbox\n\nFirst line\n\none two three four five six seven\n\n- One\n- Two\n\n- [ ] Task A\n- [ ] Task B\n",
  "Projects.md": "# Projects\n\nBuild",
  "Projects/Mobile App.md": "# Mobile App\n\nPhone",
};

const toolbar = (app: AetherApp) =>
  app.page.getByRole("toolbar", { name: "Editor toolbar" });
const button = (app: AetherApp, name: string) =>
  toolbar(app).getByRole("button", { name, exact: true });

async function openInbox(app: AetherApp, extra: Record<string, string> = {}) {
  await app.seed({ ...FILES, ...extra });
  await app.page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: /^Inbox/ })
    .tap();
  await expect(app.editor.locator("h1").first()).toHaveText("Inbox");
}

/** Taps into the block whose text is `block`, as a finger does, with the caret at its end. */
async function tapInto(app: AetherApp, block: string) {
  await app.editor.getByText(block, { exact: true }).tap();
  await expect(app.editor).toBeFocused();
  await expect
    .poll(async () => (await app.editorSelection()).block)
    .toBe(block);
  await app.page.keyboard.press("End");
}

test("shows only while the editor has focus, and Close keyboard blurs it", async ({
  app,
}) => {
  await openInbox(app);
  await expect(toolbar(app)).toBeHidden();

  await tapInto(app, "First line");
  await expect(toolbar(app)).toBeVisible();
  await expect(button(app, "Insert block")).toBeVisible();
  // Thumb-sized targets
  for (const name of ["Insert block", "Undo", "Close keyboard"]) {
    const box = await button(app, name).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  await app.screenshotThemes("toolbar-shown");

  await button(app, "Close keyboard").tap();
  await expect(app.editor).not.toBeFocused();
  await expect(toolbar(app)).toBeHidden();
  await app.screenshot("toolbar-hidden-after-close");
});

test("pins to the top of the soft keyboard", async ({ app }) => {
  // The phone's keyboard shrinks the visual viewport and leaves the layout
  // viewport alone; a stand-in visualViewport plays the keyboard here.
  await app.page.addInitScript(() => {
    const fake = Object.assign(new EventTarget(), {
      height: window.innerHeight,
      width: window.innerWidth,
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
    });
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: fake,
    });
  });
  await openInbox(app);
  await tapInto(app, "First line");
  const bottom = () =>
    toolbar(app).evaluate((el) => el.getBoundingClientRect().bottom);
  const innerHeight = await app.page.evaluate(() => window.innerHeight);
  await expect.poll(bottom).toBe(innerHeight);

  const keyboard = (height: number, offsetTop: number) =>
    app.page.evaluate(
      ([h, top]) => {
        const viewport = window.visualViewport;
        if (!viewport) throw new Error("no visualViewport");
        // The stand-in's fields are plain, so they take new values
        Object.assign(viewport, { height: h, offsetTop: top });
        viewport.dispatchEvent(new Event("resize"));
        viewport.dispatchEvent(new Event("scroll"));
      },
      [height, offsetTop] as const,
    );

  await keyboard(500, 0);
  await expect.poll(bottom).toBe(500);
  await app.screenshot("toolbar-above-keyboard");

  // Panned: the visual viewport's bottom edge is offsetTop + height
  await keyboard(500, 40);
  await expect.poll(bottom).toBe(540);

  await keyboard(innerHeight, 0);
  await expect.poll(bottom).toBe(innerHeight);

  // WebView 158 on a 2.625 dpr phone reports the visual viewport 0.14px
  // short of the layout viewport with no keyboard: not a keyboard
  await keyboard(innerHeight - 0.14, 0);
  await expect.poll(bottom).toBe(innerHeight);
});

test("+ hides the keyboard for a sheet of the slash menu's blocks, and inserts one below", async ({
  app,
}) => {
  await openInbox(app);

  await tapInto(app, "First line");

  await button(app, "Insert block").tap();
  const sheet = app.page.getByRole("menu", { name: "Insert block" });
  await expect(sheet).toBeVisible();
  // The sheet takes the keyboard's place
  await expect(app.editor).not.toBeFocused();
  await expect(toolbar(app)).toBeVisible();
  const sheetLabels = await sheet.getByRole("menuitem").allTextContents();
  expect(sheetLabels.length).toBeGreaterThan(10);
  // Android's file picker returns content:// URIs, which the asset commands cannot read
  expect(sheetLabels).not.toContain("File");
  expect(sheetLabels).not.toContain("Image");
  await app.screenshot("insert-sheet");

  await sheet.getByRole("menuitem", { name: "Heading 2" }).tap();
  await expect(sheet).toBeHidden();
  await expect(app.editor).toBeFocused();
  await app.page.keyboard.type("Section");
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain("First line\n\n## Section\n\none two");
  await app.screenshot("insert-sheet-heading");

  // The same items as the slash menu, in the same order
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("/");
  const slashItems = app.page.locator("[data-tippy-root] button[data-index]");
  await expect(slashItems.first()).toBeVisible();
  expect(await slashItems.allTextContents()).toEqual(sheetLabels);
});

test("Aa marks the selection with each mark, and links it", async ({ app }) => {
  await openInbox(app);
  await tapInto(app, "one two three four five six seven");
  await button(app, "Text style").tap();
  const marks = app.page.getByRole("toolbar", { name: "Text style" });
  await expect(marks).toBeVisible();

  const cases: [string, string][] = [
    ["one", "Bold"],
    ["two", "Italic"],
    ["three", "Strikethrough"],
    ["four", "Inline code"],
    ["five", "Highlight"],
  ];
  for (const [word, mark] of cases) {
    await app.select(word);
    await marks.getByRole("button", { name: mark, exact: true }).tap();
    await expect(
      marks.getByRole("button", { name: mark, exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    // The keyboard stays up: the editor keeps focus
    await expect(app.editor).toBeFocused();
  }
  await app.screenshot("text-style-marks");

  await app.select("six");
  await marks.getByRole("button", { name: "Link", exact: true }).tap();
  const url = app.page.getByRole("textbox", { name: "Link URL" });
  await expect(url).toBeFocused();
  await url.fill("example.com");
  await url.press("Enter");

  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain(
      "**one** *two* ~~three~~ `four` <mark>five</mark> [six](https://example.com) seven",
    );
  await app.screenshot("text-style-link");
});

test("Turn into converts the block at the caret", async ({ app }) => {
  await openInbox(app);
  await tapInto(app, "First line");
  await button(app, "Turn into").tap();
  const types = app.page.getByRole("menu", { name: "Turn into" });
  await expect(
    types.getByRole("menuitemradio", { name: "Text" }),
  ).toHaveAttribute("aria-checked", "true");
  await app.screenshot("turn-into");

  await types.getByRole("menuitemradio", { name: "Heading 2" }).tap();
  await expect(types).toBeHidden();
  await expect(app.editor.locator("h2")).toHaveText("First line");
  await expect(app.editor).toBeFocused();
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain("# Inbox\n\n## First line\n\n");
});

test("Undo and Redo", async ({ app }) => {
  await openInbox(app);
  await tapInto(app, "First line");
  await app.page.keyboard.type(" more");
  await expect(app.editor).toContainText("First line more");

  await button(app, "Undo").tap();
  await expect(app.editor).not.toContainText("First line more");
  await expect(app.editor).toContainText("First line");
  await expect(app.editor).toBeFocused();

  await button(app, "Redo").tap();
  await expect(app.editor).toContainText("First line more");
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain("First line more");
  await app.screenshot("undo-redo");

  // Opening the page was not an edit: undoing past the typing leaves it be
  await button(app, "Undo").tap();
  await expect(app.editor).not.toContainText("First line more");
  await button(app, "Undo").tap();
  await expect(app.editor).toContainText("First line");
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain("# Inbox\n\nFirst line\n\none two");
});

test("@ searches pages and inserts the relative link desktop writes", async ({
  app,
}) => {
  await openInbox(app);
  await tapInto(app, "First line");
  await app.page.keyboard.type(" see ");

  await button(app, "Link to page").tap();
  const search = app.page.getByRole("searchbox", { name: "Link to page" });
  await expect(search).toBeFocused();
  await search.fill("mob");
  const results = app.page.getByRole("menu", { name: "Pages to link" });
  await expect(results.getByRole("menuitem")).toHaveText(["Mobile App"]);
  await app.screenshot("link-to-page");

  await results.getByRole("menuitem", { name: "Mobile App" }).tap();
  await expect(results).toBeHidden();
  await expect(app.editor).toBeFocused();
  // The link ends at the caret: what follows is plain text
  await app.page.keyboard.type(" now");
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain("First line see [Mobile App](Projects/Mobile%20App.md) now");
  await app.screenshot("link-to-page-inserted");
});

test("Link to page tells same-title pages apart by their parent", async ({
  app,
}) => {
  await openInbox(app, {
    "Projects/Meeting notes.md": "# Meeting notes\n\nA",
    "Archive/2025/Meeting notes.md": "# Meeting notes\n\nB",
  });
  await tapInto(app, "First line");
  await button(app, "Link to page").tap();
  await app.page
    .getByRole("searchbox", { name: "Link to page" })
    .fill("meeting");
  const results = app.page.getByRole("menu", { name: "Pages to link" });
  await expect(results.getByRole("menuitem")).toHaveCount(2);
  await expect(
    results.getByRole("menuitem", { name: "Meeting notes Projects" }),
  ).toBeVisible();
  await expect(
    results.getByRole("menuitem", { name: "Meeting notes Archive / 2025" }),
  ).toBeVisible();
  await app.screenshot("link-to-page-same-titles");
});

test("Indent and Outdent move list and task items", async ({ app }) => {
  await openInbox(app);
  await tapInto(app, "Two");
  await button(app, "Indent").tap();
  await expect(app.editor.locator("li li")).toHaveText("Two");
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain("- One\n  - Two");
  await app.screenshot("indented");
  await button(app, "Outdent").tap();
  await expect(app.editor.locator("li li")).toHaveCount(0);
  await expect.poll(() => app.savedMarkdown("Inbox")).toContain("- One\n- Two");

  await tapInto(app, "Task B");
  await button(app, "Indent").tap();
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain("- [ ] Task A\n  - [ ] Task B");
  await button(app, "Outdent").tap();
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain("- [ ] Task A\n- [ ] Task B");
  await expect(app.editor).toBeFocused();
});

test("Delete block removes the block at the caret", async ({ app }) => {
  await openInbox(app);
  await tapInto(app, "First line");
  await button(app, "Delete block").tap();
  await expect(app.editor).not.toContainText("First line");
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toMatch(/^# Inbox\n\none two/);
  await app.screenshot("deleted-block");
});

test("a long-press keeps the word it selected", async ({ app }) => {
  await openInbox(app);
  await tapInto(app, "one two three four five six seven");
  // Android selects the word under the finger, then fires contextmenu
  await app.select("three");
  await app.page.evaluate(() => {
    const word = getSelection()!.getRangeAt(0).getBoundingClientRect();
    const at = { clientX: word.x + word.width / 2, clientY: word.y + 2 };
    document.elementFromPoint(at.clientX, at.clientY)!.dispatchEvent(
      new MouseEvent("contextmenu", {
        ...at,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await app.page.waitForTimeout(100);
  expect((await app.editorSelection()).text).toBe("three");
  await app.screenshot("long-press-selection");
});

test("Image opens the photo picker and adds the photo through the asset flow", async ({
  app,
}) => {
  await openInbox(app);
  await tapInto(app, "First line");

  const chooser = app.page.waitForEvent("filechooser");
  await button(app, "Add image").tap();
  // The photo the user picks, set on the input the button opened
  await (await chooser).element().evaluate((input) => {
    if (!(input instanceof HTMLInputElement)) throw new Error("not an input");
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
    ]);
    const picked = new DataTransfer();
    picked.items.add(new File([jpeg], "photo.jpg", { type: "image/jpeg" }));
    input.files = picked.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

  const assets = async () =>
    (await app.fileList()).filter((p) => p.startsWith("assets/"));
  await expect
    .poll(assets)
    .toEqual([expect.stringMatching(/^assets\/screenshot-\d+\.jpg$/)]);
  const [saved] = await assets();
  await expect(app.editor.locator("img")).toHaveAttribute(
    "src",
    displayUrl(saved),
  );
  await expect
    .poll(() => app.savedMarkdown("Inbox"))
    .toContain(`![](${saved})`);
  await app.screenshot("image-added");
});
