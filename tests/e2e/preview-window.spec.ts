import { expect, test } from "./app";

test("the preview window notices a change made elsewhere after its own save", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.bootPreview({ "Note.md": "# Note\n\nBody\n" }, "Note.md");
  await app.typeAtEnd("Body", " typed here");
  await app.page.clock.runFor(1000);
  await expect.poll(() => app.file("Note.md")).toContain("typed here");

  await app.writeExternally("Note.md", "# Note\n\nChanged elsewhere\n");
  await app.page.evaluate(() => window.dispatchEvent(new Event("focus")));

  await expect(app.editor).toContainText("Changed elsewhere");
  await app.screenshot("preview-reloads-external-change");
});
