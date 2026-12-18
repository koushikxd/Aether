import { expect, test, type AetherApp } from "./app";

async function openNote(app: AetherApp, body: string) {
  await app.seed({ "Note.md": `# Note\n\n${body}\n` });
  await app.open("Note");
  await expect(app.editor.locator("h1")).toHaveText("Note");
}

async function taken(app: AetherApp, action: "copy" | "cut"): Promise<string> {
  const text = await app.page.evaluateHandle((type) => {
    const clipboard = { text: "" };
    document.addEventListener(
      type,
      (e) => (clipboard.text = e.clipboardData?.getData("text/plain") ?? ""),
      { once: true },
    );
    return clipboard;
  }, action);
  await app.page.keyboard.press(
    `ControlOrMeta+${action === "cut" ? "x" : "c"}`,
  );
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

  expect(await taken(app, "copy")).toBe(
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

test("markdown pasted inside a code block stays inside it as text", async ({
  app,
}) => {
  await openNote(app, "```\nstart\n```");
  await app.caretAtEnd("start");
  const pasted = "Audit:\n\n- **one**\n- two";
  await app.editor.evaluate((root, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    root.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true }),
    );
  }, pasted);

  await expect
    .poll(async () => {
      const saved = (await app.savedMarkdown("Note")) ?? "";
      return [saved.includes(pasted), saved.replace(pasted, "")];
    })
    .toEqual([true, "# Note\n\n```\nstart\n```"]);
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

test("cut with nothing selected cuts the line the caret is on", async ({
  app,
}) => {
  await openNote(
    app,
    "first\n\nsecond **line**\n\n- one\n- two\n\n```\nlet a;\nlet b;\n```\n\nlast",
  );
  const body = () => app.savedMarkdown("Note");

  await app.caretAtEnd("second line");
  expect(await taken(app, "cut")).toBe("second line");
  await expect
    .poll(body)
    .toBe(
      "# Note\n\nfirst\n\n- one\n- two\n\n```\nlet a;\nlet b;\n```\n\nlast",
    );

  await app.caretAtEnd("two");
  expect(await taken(app, "cut")).toBe("two");
  await expect
    .poll(body)
    .toBe("# Note\n\nfirst\n\n- one\n\n```\nlet a;\nlet b;\n```\n\nlast");

  await app.editor.locator("pre code").click({ position: { x: 5, y: 8 } });
  expect((await taken(app, "cut")).trim()).toBe("let a;");
  await expect
    .poll(body)
    .toBe("# Note\n\nfirst\n\n- one\n\n```\nlet b;\n```\n\nlast");

  await app.caretAtEnd("last");
  await app.page.keyboard.press("ControlOrMeta+x");
  await app.caretAtEnd("first");
  await app.page.keyboard.press("ControlOrMeta+v");
  await expect
    .poll(body)
    .toBe("# Note\n\nfirst\n\nlast\n\n- one\n\n```\nlet b;\n```");
});

test("cutting the title's line keeps the title in place, and undo brings it back", async ({
  app,
}) => {
  await openNote(app, "Body");
  await app.caretAtEnd("Note");

  expect(await taken(app, "cut")).toBe("Note");
  await expect(app.editor.locator("h1")).toHaveText("");
  await expect(app.editor.locator("p").first()).toHaveText("Body");
  await app.page.keyboard.press("ControlOrMeta+z");
  await expect(app.editor.locator("h1")).toHaveText(["Note"]);
});

test("cut with nothing selected cuts the line in the Markdown source", async ({
  app,
}) => {
  await openNote(app, "first\n\nsecond\n\nlast");
  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  const source = app.page.locator("textarea");
  await source.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    const caret = el.value.indexOf("second") + 3;
    el.setSelectionRange(caret, caret);
  });

  await app.page.keyboard.press("ControlOrMeta+x");
  await expect(source).toHaveValue(/^# Note\n\nfirst\n\n\nlast\n?$/);
});
