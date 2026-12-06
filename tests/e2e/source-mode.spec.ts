import { expect, test } from "./app";

test("leaving source mode shows the block that was at the top", async ({
  app,
}) => {
  const before = Array.from({ length: 20 }, (_, i) =>
    i % 2 ? `\`\`\`ts\nconst line${i} = ${i};\n\`\`\`` : `Line ${i}`,
  ).join("\n\n");
  const after = Array.from({ length: 40 }, (_, i) => `After ${i}`).join("\n\n");
  await app.seed({ "Note.md": `# Note\n\n${before}\n\nAnchor\n\n${after}\n` });
  await app.open("Note");
  const anchor = app.editor.getByText("Anchor", { exact: true });
  const scroller = app.page.locator("[data-editor-scroll]");
  const offset = async () => {
    const [block, view] = await Promise.all([
      anchor.boundingBox(),
      scroller.boundingBox(),
    ]);
    return Math.round((block?.y ?? 0) - (view?.y ?? 0));
  };
  await anchor.click();
  await anchor.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await expect.poll(async () => Math.abs(await offset())).toBeLessThan(30);

  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  await expect(app.page.locator("textarea")).toBeVisible();
  await app.page.keyboard.press("ControlOrMeta+Shift+m");
  await expect(anchor).toBeVisible();
  await app.screenshot("source-mode-back-at-anchor");
  expect(Math.abs(await offset())).toBeLessThan(30);
});
