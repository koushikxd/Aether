import { expect, test } from "./app";
import plainTexts from "../fixtures/plain-text-round-trip.json" with { type: "json" };

const CASES: Record<string, string> = {
  "bare url": "https://example.com/a?utm_source=x&utm_medium=email",
  "underscores in link text": "[report_final_v2.pdf](https://example.com/r)",
  "ampersand in link text": "[Q&A notes](https://example.com/qa)",
  table:
    "| Name                   | Owner |\n| ---------------------- | ----- |\n| Quarterly planning doc | Ana   |",
  "bullet list": "- one\n- two\n  - nested",
  "ordered list": "1. one\n2. two",
  "task list": "- [ ] todo\n- [x] done",
  code: "```ts\nconst a_b = 1;\n```",
  "inline code": "Run `pnpm test_all` now",
  emphasis: "**bold** and *italic* and ~~gone~~",
  "escaped markup": "\\*not bold\\* and \\_not italic\\_",
  "hard break": "line one  \nline two",
  ...Object.fromEntries(plainTexts.map((text) => [text, text])),
};

test("opening and saving keeps every case unchanged", async ({ app }) => {
  const cases = Object.entries(CASES).map(([name, block], i) => ({
    name,
    id: `Case ${i + 1}`,
    markdown: `# Case ${i + 1}\n\n${block}\n\nEnd`,
  }));
  await app.page.clock.install();
  await app.seed(
    Object.fromEntries(cases.map(({ id, markdown }) => [`${id}.md`, markdown])),
  );

  for (const { name, id, markdown } of cases) {
    await app.open(id);
    await expect(app.editor.locator("h1")).toHaveText(id);
    await app.resave("End");
    await app.page.clock.runFor(1000);
    await expect.poll(() => app.savedMarkdown(id)).toBeDefined();
    await app.screenshot(`round-trip-${name.replace(/\W+/g, "-")}`);
    expect.soft(await app.savedMarkdown(id), name).toBe(markdown);
  }
});

test("a wikilink to a title with brackets reads and saves whole", async ({
  app,
}) => {
  const markdown = "# Note\n\nSee [[Page [v2]]] and [[Plain]].\n\nEnd";
  await app.page.clock.install();
  await app.seed({ "Note.md": markdown });
  await app.open("Note");

  const links = app.editor.locator("[data-wikilink]");
  await expect(links).toHaveText(["Page [v2]", "Plain"]);
  await app.resave("End");
  await app.page.clock.runFor(1000);
  await expect.poll(() => app.savedMarkdown("Note")).toBe(markdown);
  await app.screenshot("wikilink-brackets");
});

test("a page ending in a block the editor pads with an empty line saves unchanged", async ({
  app,
}) => {
  const endings: Record<string, [string, string]> = {
    list: ["- one\n- two", "two"],
    table: ["| A   | B   |\n| --- | --- |\n| one | two |", "two"],
    heading: ["## Last", "Last"],
  };
  await app.page.clock.install();
  await app.seed(
    Object.fromEntries(
      Object.entries(endings).map(([name, [block]]) => [
        `${name}.md`,
        `# ${name}\n\nStart\n\n${block}`,
      ]),
    ),
  );
  for (const [name, [block, last]] of Object.entries(endings)) {
    await app.open(name);
    await app.resave(last);
    await app.page.clock.runFor(1000);
    await expect
      .poll(() => app.calls("save_page"))
      .toContainEqual(
        expect.objectContaining({
          args: expect.objectContaining({ id: name }),
        }),
      );
    expect
      .soft(await app.savedMarkdown(name), name)
      .toBe(`# ${name}\n\nStart\n\n${block}`);
  }
  await app.screenshot("trailing-blocks");
});
