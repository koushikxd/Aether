import { expect, test, type AetherApp } from "./app";

async function openNote(app: AetherApp, body: string) {
  await app.seed({ "Note.md": `# Note\n\n${body}\n` });
  await app.open("Note");
  await expect(app.editor.locator("h1")).toHaveText("Note");
}

async function copied(app: AetherApp): Promise<string> {
  const text = await app.page.evaluateHandle(() => {
    const clipboard = { text: "" };
    document.addEventListener(
      "copy",
      (e) => (clipboard.text = e.clipboardData?.getData("text/plain") ?? ""),
      { once: true },
    );
    return clipboard;
  });
  await app.page.keyboard.press("ControlOrMeta+c");
  return text.evaluate((clipboard) => clipboard.text);
}

async function clickSettled(app: AetherApp) {
  await app.page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
}

async function selectAll(app: AetherApp) {
  await app.editor.locator("h1").click();
  await clickSettled(app);
  await app.page.keyboard.press("ControlOrMeta+a");
}

test("copying from the formatted view gives the selected text without markdown", async ({
  app,
}) => {
  await openNote(
    app,
    [
      "Some **bold** and [a link](https://example.com).",
      "<details><summary>Background Colors</summary>\n\n</details>",
      "- one\n- two\n  - nested",
      "| A   | B   |\n| --- | --- |\n| 1   | 2   |",
      "```js\nlet a;\nlet b;\n```",
      "Math $x^2$ with [[Page]] here",
      "line one  \nline two",
    ].join("\n\n"),
  );
  await selectAll(app);

  expect(await copied(app)).toBe(
    [
      "Note",
      "Some bold and a link.",
      "Background Colors",
      "one\ntwo\nnested",
      "A\tB\n1\t2",
      "let a;\nlet b;",
      "Math x^2 with Page here",
      "line one\nline two",
    ].join("\n\n"),
  );
});

test("copying from the Markdown source gives the markdown", async ({ app }) => {
  await openNote(app, "Some **bold** text");
  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  const source = app.page.locator("textarea");
  await source.click();
  await app.page.keyboard.press("ControlOrMeta+a");
  await app.page.keyboard.press("ControlOrMeta+c");
  await app.page.keyboard.press("ArrowRight");
  await app.page.keyboard.press("ControlOrMeta+v");

  await expect(source).toHaveValue(
    /Some \*\*bold\*\* text[\s\S]*Some \*\*bold\*\* text/,
  );
});

test("pasting what was copied in the app keeps its formatting", async ({
  app,
}) => {
  const body = [
    "Some **bold**, 2 \\* 3, and `code`.",
    "1. first\n2. second",
    "- [x] done",
    "> [!warning] ⚠️ Careful\n> Inside",
    "<details><summary>More</summary>\n\nHidden\n\n</details>",
    "```ts\nconst a = 1;\n```",
    "Typed \\*\\*stars\\*\\* and $x^2$ and [[Page]]",
    "$$\ny^2\n$$",
    "[report.pdf](assets/report.pdf)",
  ].join("\n\n");
  await app.seed({
    "Note.md": `# Note\n\n${body}\n`,
    "Other.md": "# Other\n\nEnd\n",
    "assets/report.pdf": "pdf",
  });
  await app.open("Note");
  await expect(app.editor.locator("h1")).toHaveText("Note");
  await selectAll(app);
  await app.page.keyboard.press("ControlOrMeta+c");
  await app.open("Other");
  await expect(app.editor.locator("h1")).toHaveText("Other");
  await selectAll(app);
  await app.page.keyboard.press("ControlOrMeta+v");

  await expect.poll(() => app.savedMarkdown("Other")).toBe(`# Note\n\n${body}`);
});

test("a pasted file card opens only files in the workspace's assets", async ({
  app,
}) => {
  await openNote(app, "Body");
  await app.caretAtEnd("Body");
  const cards = ["/Applications/Calculator.app", "/fake/workspace/assets/a.pdf"]
    .map(
      (path) =>
        `<div data-file-card data-href="asset://localhost/${encodeURIComponent(path)}" data-name="${path}"></div>`,
    )
    .join("");
  await app.editor.evaluate((root, html) => {
    const data = new DataTransfer();
    data.setData("text/html", html);
    root.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true }),
    );
  }, `<div data-pm-slice="0 0 []">${cards}</div>`);

  await expect(app.editor.locator("[data-file-card]")).toHaveText([
    "/fake/workspace/assets/a.pdf",
  ]);
});
