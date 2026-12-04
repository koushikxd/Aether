import { expect, test } from "./app";

test("the bundled text and code fonts load", async ({ app }) => {
  await app.seed({
    "Welcome.md": "# Welcome\n\nReadable text with `some code`.\n",
  });
  await app.open("Welcome");
  await expect(app.editor.locator("code")).toHaveText("some code");

  const loaded = await app.page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((f) => f.status === "loaded")
      .map((f) => f.family);
  });
  expect(loaded).toEqual(
    expect.arrayContaining(["Geist Variable", "Geist Mono Variable"]),
  );
  await app.screenshot("fonts");
});
