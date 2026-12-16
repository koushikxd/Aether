import { expect, test, type AetherApp } from "./app";

const popup = (app: AetherApp) => app.page.locator("[data-tippy-root]");

async function caretBefore(app: AetherApp, block: string, rest: string) {
  await app.caretAtEnd(block);
  for (let i = 0; i < rest.length; i += 1) {
    await app.page.keyboard.press("ArrowLeft");
  }
  await expect
    .poll(async () => (await app.editorSelection()).offset)
    .toBe(block.length - rest.length);
}

async function openPage(app: AetherApp) {
  await app.seed({ "Note.md": "# Note\n\nBody\n" });
  await app.open("Note");
  await expect(app.editor).toContainText("Body");
}

test("the slash menu inserts a table", async ({ app }) => {
  await openPage(app);
  await app.slash("Body", "table");
  await expect(app.editor.locator("table tr")).toHaveCount(3);
  await app.page.keyboard.type("A");
  await app.page.keyboard.press("Tab");
  await app.page.keyboard.type("B");

  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toContain(
      "| A   | B   |     |\n| --- | --- | --- |\n|     |     |     |\n|     |     |     |",
    );
});

test("the slash menu inserts block math", async ({ app }) => {
  await openPage(app);
  await app.slash("Body", "math");
  await app.page.getByRole("textbox", { name: "Formula" }).fill("x^2");
  await app.page.keyboard.press("ControlOrMeta+Enter");

  await expect(app.editor.locator(".katex")).toBeVisible();
  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toMatch(/^# Note\n\nBody\n\n\$\$\nx\^2\n\$\$\n*$/);
});

test("[[ inserts the relative link Link to page writes on the phone", async ({
  app,
}) => {
  await app.seed({
    "Notes/Index.md": "# Index\n\nEnd\n",
    "Projects/Beta Plan.md": "# Beta Plan\n\nBeta body.\n",
  });
  await app.open("Notes/Index");
  await app.typeAtEnd("End", " [[beta");
  await expect(app.page.locator("[data-tippy-root]")).toContainText(
    "Beta Plan",
  );
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type(" now");

  await expect
    .poll(() => app.savedMarkdown("Notes/Index"))
    .toBe("# Index\n\nEnd [Beta Plan](../Projects/Beta%20Plan.md) now");
  await app.editor.getByRole("link", { name: "Beta Plan" }).click();
  await expect(app.editor).toContainText("Beta body.");
});

test("/ in the middle of a sentence puts inline math at the cursor", async ({
  app,
}) => {
  await app.seed({ "Note.md": "# Note\n\nThe area is known.\n" });
  await app.open("Note");
  await caretBefore(app, "The area is known.", "known.");
  await app.page.keyboard.type("/inline");
  await app.page.keyboard.press("Enter");
  await app.page.getByRole("textbox", { name: "Formula" }).fill("x^2");
  await app.page.keyboard.press("ControlOrMeta+Enter");

  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toBe("# Note\n\nThe area is $x^2$known.");
});

test("/ opens nothing inside a word, a path, a URL, or code", async ({
  app,
}) => {
  await app.seed({
    "Note.md": "# Note\n\nBody\n\n**and**\n\nRun `npm start`\n",
  });
  await app.open("Note");
  await app.typeAtEnd("Body", " and/or src/lib https://example.com/docs");
  await expect(popup(app)).toHaveCount(0);
  await app.page.keyboard.type(" /");
  await expect(popup(app)).toContainText("Heading 1");
  await app.page.keyboard.press("Escape");

  await app.caretAtEnd("and");
  await app.page.keyboard.press("ControlOrMeta+b");
  await app.page.keyboard.type("/");
  await expect(popup(app)).toHaveCount(0);

  await caretBefore(app, "Run npm start", "start");
  await app.page.keyboard.type("/");
  await expect(popup(app)).toHaveCount(0);
});

test("the caret passing a / already in the text opens nothing", async ({
  app,
}) => {
  await app.seed({ "Note.md": "# Note\n\nRun /image\n" });
  await app.open("Note");
  await caretBefore(app, "Run /image", "e");
  await expect(popup(app)).toHaveCount(0);
  await app.page.keyboard.press("ArrowRight");
  await expect
    .poll(async () => (await app.editorSelection()).offset)
    .toBe("Run /image".length);
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("Next");
  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toBe("# Note\n\nRun /image\n\nNext");
});

test("a block type picked in the middle of a line keeps the line's text", async ({
  app,
}) => {
  await app.seed({ "Note.md": "# Note\n\nShip the beta\n" });
  await app.open("Note");
  await caretBefore(app, "Ship the beta", "beta");
  await app.page.keyboard.type("/h2");
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("new ");
  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toBe("# Note\n\n## Ship the new beta");
});

for (const { name, query, saved } of [
  { name: "divider", query: "divider", saved: "Ship the beta\n\n---\n\nEnd" },
  {
    name: "code block",
    query: "code",
    saved: "Ship the beta\n\n```\n\n```\n\nEnd",
  },
  {
    name: "table",
    query: "table",
    saved:
      "Ship the beta\n\n|     |     |     |\n| --- | --- | --- |\n|     |     |     |\n|     |     |     |\n\nEnd",
  },
]) {
  test(`a ${name} picked in the middle of a line goes below it`, async ({
    app,
  }) => {
    await app.seed({ "Note.md": "# Note\n\nShip the beta\n\nEnd\n" });
    await app.open("Note");
    await caretBefore(app, "Ship the beta", "beta");
    await app.page.keyboard.type(`/${query}`);
    await app.page.keyboard.press("Enter");
    await expect
      .poll(() => app.savedMarkdown("Note"))
      .toBe(`# Note\n\n${saved}`);
  });
}

test("a divider picked in a list item stays in that item, and one picked in a table goes below the table", async ({
  app,
}) => {
  await app.seed({
    "Note.md":
      "# Note\n\n- One\n- Two\n\n| Cell | B |\n| --- | --- |\n| c | d |\n\nEnd\n",
  });
  await app.open("Note");
  await app.typeAtEnd("One", " /divider");
  await app.page.keyboard.press("Enter");
  await expect(app.editor.locator("li").first().locator("hr")).toHaveCount(1);
  await expect(app.editor.locator("li")).toHaveCount(2);

  await app.typeAtEnd("Cell", " /divider");
  await app.page.keyboard.press("Enter");
  await expect(app.editor.locator("table hr")).toHaveCount(0);
  await expect(app.editor.locator("hr")).toHaveCount(2);
  const list = "# Note\n\n- One \n  ***\n\n  \n- Two\n\n";
  await expect.poll(() => app.savedMarkdown("Note")).toContain(list);
  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toMatch(/\| c {4}\| d {3}\|\n\n---\n\nEnd$/);

  await app.reload();
  await app.open("Note");
  await expect(app.editor.locator("li").first().locator("hr")).toHaveCount(1);
  await app.typeAtEnd("End", " edited");
  await expect.poll(() => app.savedMarkdown("Note")).toContain("End edited");
  expect(await app.savedMarkdown("Note")).toContain(list);
});

for (const { list, item } of [
  { list: "numbered", item: "1. One" },
  { list: "to-do", item: "- [ ] One" },
]) {
  test(`a table picked in a ${list} item is still a table after reopening`, async ({
    app,
  }) => {
    await app.seed({ "Note.md": `# Note\n\n${item}\n\nEnd\n` });
    await app.open("Note");
    await app.typeAtEnd("One", " /table");
    await app.page.keyboard.press("Enter");
    await expect(app.editor.locator("li table")).toHaveCount(1);
    await expect.poll(() => app.savedMarkdown("Note")).toContain("| --- |");

    await app.reload();
    await app.open("Note");
    await expect(app.editor.locator("li table")).toHaveCount(1);
  });
}

test("Esc closes the slash menu and leaves the / in the line", async ({
  app,
}) => {
  await openPage(app);
  await app.typeAtEnd("Body", " /");
  await expect(popup(app)).toContainText("Heading 1");
  await app.page.keyboard.press("Escape");
  await expect(popup(app)).toHaveCount(0);
  await app.page.keyboard.type("tmp");
  await expect(popup(app)).toHaveCount(0);
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("Next");
  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toBe("# Note\n\nBody /tmp\n\nNext");
});

test("Enter starts a new line when no slash command matches", async ({
  app,
}) => {
  await openPage(app);
  await app.typeAtEnd("Body", " /etc");
  await expect(popup(app)).toContainText("No matching blocks.");
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("Next");
  await expect
    .poll(() => app.savedMarkdown("Note"))
    .toBe("# Note\n\nBody /etc\n\nNext");
});

test("[[ creates a sub-page with the typed name, links it, and keeps the caret in the line", async ({
  app,
}) => {
  await app.seed({
    "Notes/Index.md": "# Index\n\nEnd\n",
    "Beta Plan.md": "# Beta Plan\n",
  });
  await app.open("Notes/Index");
  await app.typeAtEnd("End", " [[Road map");
  await expect(popup(app).getByRole("button")).toHaveText([
    'New sub-page "Road map"',
  ]);
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type(" now");

  await expect
    .poll(() => app.savedMarkdown("Notes/Index"))
    .toBe("# Index\n\nEnd [Road map](Index/Road%20map.md) now");
  expect(await app.file("Notes/Index/Road map.md")).toBe("# Road map\n");
  await expect(app.editor.locator("h1").first()).toHaveText("Index");
  await app.editor.getByRole("link", { name: "Road map" }).click();
  await expect(app.editor.locator("h1").first()).toHaveText("Road map");
});

test("[[ offers the new page below the matches, and not for a title that exists", async ({
  app,
}) => {
  await app.seed({
    "Index.md": "# Index\n\nEnd\n",
    "Plan.md": "# Plan\n",
    ...Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [
        `Plan ${i}.md`,
        `# Plan ${i}\n\nBody\n`,
      ]),
    ),
  });
  await app.open("Index");
  await app.typeAtEnd("End", " [[Pla");
  const rows = popup(app).getByRole("button");
  await expect(rows).toHaveCount(11);
  await expect(rows.last()).toHaveText('New sub-page "Pla"');
  await app.page.keyboard.type("n");
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toHaveText("Plan");
  await app.page.keyboard.press("Escape");
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type("[[Plain]] text");
  await expect(app.editor).toContainText("[[Plain]] text");
  await expect(popup(app).getByText("New sub-page")).toHaveCount(0);
});

test("text typed while [[ creates the page stays outside the link", async ({
  app,
}) => {
  await app.seed({ "Index.md": "# Index\n\nEnd\n" });
  await app.open("Index");
  await app.hold("create_page");
  await app.typeAtEnd("End", " [[Road map");
  await app.page.keyboard.press("Enter");
  await app.page.keyboard.type(" ships");
  await caretBefore(app, "End Road map ships", "End Road map ships");
  await app.page.keyboard.type("The ");
  await app.release("create_page");
  await expect
    .poll(() => app.savedMarkdown("Index"))
    .toBe("# Index\n\nThe End [Road map](Index/Road%20map.md) ships");
});

test("a page [[ could not create leaves its name in the line", async ({
  app,
}) => {
  await app.seed({ "Index.md": "# Index\n\nEnd\n" });
  await app.open("Index");
  await app.fail("create_page", "The disk is full.");
  await app.typeAtEnd("End", " [[Road map");
  await app.page.keyboard.press("Enter");
  await expect(app.page.getByText("The disk is full.")).toBeVisible();
  await expect
    .poll(() => app.savedMarkdown("Index"))
    .toBe("# Index\n\nEnd Road map");
});
