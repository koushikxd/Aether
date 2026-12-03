import { expect, test } from "./app";

const PAGE = "Note";

// Markdown that other apps write, which opening and saving must leave alone
const CASES: Record<string, string> = {
  "bare url": "https://example.com/a?utm_source=x&utm_medium=email",
  "underscores in link text": "[report_final_v2.pdf](https://example.com/r)",
  "ampersand in link text": "[Q&A notes](https://example.com/qa)",
  "underscores in a word": "Call snake_case_name here",
  "ampersand in text": "Fish & chips",
  // Padded the way Aether writes tables
  table:
    "| Name                   | Owner |\n| ---------------------- | ----- |\n| Quarterly planning doc | Ana   |",
  "less than": "When a < b, swap them",
  "windows path": "Saved to C:\\Users\\ana\\notes",
  "bullet list": "- one\n- two\n  - nested",
  "ordered list": "1. one\n2. two",
  "task list": "- [ ] todo\n- [x] done",
  code: "```ts\nconst a_b = 1;\n```",
  "inline code": "Run `pnpm test_all` now",
  emphasis: "**bold** and *italic* and ~~gone~~",
  "escaped markup": "\\*not bold\\* and \\_not italic\\_",
  "hard break": "line one  \nline two",
};

for (const [name, block] of Object.entries(CASES)) {
  test(`opening and saving keeps ${name} unchanged`, async ({ app }) => {
    const markdown = `# Note\n\n${block}\n\nEnd`;
    await app.seed({ [`${PAGE}.md`]: markdown });
    await app.open(PAGE);
    await expect(app.editor.locator("h1")).toHaveText("Note");
    await app.resave("End");
    await expect.poll(() => app.savedMarkdown(PAGE)).toBeDefined();
    await app.screenshot(`round-trip-${name.replace(/ /g, "-")}`);
    expect(await app.savedMarkdown(PAGE)).toBe(markdown);
  });
}
