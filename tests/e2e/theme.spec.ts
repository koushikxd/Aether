import { expect, test } from "./app";

test("the app follows the system light or dark appearance", async ({ app }) => {
  await app.page.emulateMedia({ colorScheme: "dark" });
  await app.seed({ "Welcome.md": "# Welcome\n\nReadable text.\n" });
  await app.open("Welcome");
  await expect(app.editor).toContainText("Readable text.");
  await expect.poll(() => app.isDark()).toBe(true);
  await app.screenshot("theme-dark");

  await app.page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => app.isDark()).toBe(false);
  await app.screenshot("theme-light");
});
