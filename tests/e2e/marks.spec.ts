import { expect, test } from "./app";

test("highlight, underline and text color from the toolbar save as inline HTML and round-trip", async ({
  app,
}) => {
  await app.page.emulateMedia({ colorScheme: "light" });
  await app.seed({ "Note.md": "# Note\n\nalpha beta gamma delta" });
  await app.open("Note");
  await expect(app.editor.locator("h1")).toHaveText("Note");
  const toolbar = app.page.getByRole("toolbar", { name: "Formatting" });
  const color = async (name: string) => {
    await toolbar.getByRole("button", { name: "Text color" }).click();
    await app.page.getByRole("menuitem", { name }).click();
  };

  await app.select("alpha");
  await toolbar.getByRole("button", { name: /^Highlight/ }).click();
  await app.select("beta");
  await color("Red");
  await app.select("gamma");
  await toolbar.getByRole("button", { name: /^Underline/ }).click();
  await app.select("delta");
  await color("Blue");
  await app.select("delta");
  await color("Default");

  const expected =
    '# Note\n\n<mark>alpha</mark> <span style="color: #d44c47">beta</span> <u>gamma</u> delta';
  await expect.poll(() => app.savedMarkdown("Note")).toBe(expected);
  await app.select("beta");
  await app.screenshot("marks");

  await app.reload();
  await app.open("Note");
  await expect(app.editor.locator("mark")).toHaveText("alpha");
  await expect(app.editor.locator("span[style]")).toHaveText("beta");
  await expect(app.editor.locator("span[style]")).toHaveCSS(
    "color",
    "rgb(212, 76, 71)",
  );
  await expect(app.editor.locator("u")).toHaveText("gamma");
  await app.resave("alpha beta gamma delta");
  await expect.poll(() => app.savedMarkdown("Note")).toBe(expected);
});

test("marks nest with other inline formatting and parse back unchanged", async ({
  app,
}) => {
  const markdown =
    '# Note\n\n**<mark>bold mark</mark>** <span style="color: #337ea9">*blue italic*</span> <mark>with <u>under</u></mark>\n\nEnd';
  await app.seed({ "Note.md": markdown });
  await app.open("Note");
  await expect(app.editor.locator("strong mark, mark strong")).toHaveText(
    "bold mark",
  );
  await expect(app.editor.locator("span[style] em, em span[style]")).toHaveText(
    "blue italic",
  );
  await expect(app.editor.locator("mark u, u mark")).toHaveText("under");

  await app.resave("End");
  await expect.poll(() => app.savedMarkdown("Note")).toBe(markdown);
});

test("Cmd+click opens a web link, a plain click does not, and a script link never reaches the backend as a script", async ({
  app,
}) => {
  await app.seed({
    "Links.md":
      "# Links\n\n[Site](https://example.com) and [Script](javascript:alert(1))\n",
  });
  await app.open("Links");
  const opened = async () =>
    (await app.calls("open_url_safe")).map((c) => c.args.url);
  await app.editor
    .getByRole("link", { name: "Site" })
    .click({ modifiers: ["ControlOrMeta"] });
  await expect.poll(opened).toEqual(["https://example.com"]);

  await app.editor.getByRole("link", { name: "Site" }).click();
  await app.editor
    .getByRole("link", { name: "Script" })
    .click({ modifiers: ["ControlOrMeta"] });
  await app.editor
    .getByRole("link", { name: "Site" })
    .click({ modifiers: ["ControlOrMeta"] });
  await expect
    .poll(async () =>
      (await opened()).filter((url) => url === "https://example.com"),
    )
    .toHaveLength(2);
  expect(await opened()).not.toContainEqual(
    expect.stringMatching(/^javascript:/i),
  );
  await app.screenshot("link-scheme-refused");
});

test("only links that open in the browser hint at Cmd+click; page links open on a plain click", async ({
  app,
}) => {
  await app.seed({
    "Links.md":
      "# Links\n\n[Site](https://example.com), [Mail](mailto:a@example.com) and [Other](Other.md)\n",
    "Other.md": "# Other\n\nOther body.\n",
  });
  await app.open("Links");
  const hint = (name: string) =>
    app.editor
      .getByRole("link", { name })
      .evaluate((link) => getComputedStyle(link, "::after").content);

  expect(await hint("Site")).toMatch(/click to open/);
  expect(await hint("Mail")).toMatch(/click to open/);
  expect(await hint("Other")).toBe("none");
  await app.editor.getByRole("link", { name: "Other" }).hover();
  await app.screenshot("page-link-without-hint");

  await app.editor.getByRole("link", { name: "Other" }).click();
  await expect(app.editor).toContainText("Other body.");
});
