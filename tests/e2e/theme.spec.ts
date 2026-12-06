import { expect, test } from "./app";
import { DEFAULT_THEME_COLORS } from "../../src/lib/settings";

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

test("the color settings show the colors each theme paints by default", async ({
  app,
}) => {
  await app.seed({ "Welcome.md": "# Welcome\n" });
  for (const mode of ["light", "dark"] as const) {
    await app.page.emulateMedia({ colorScheme: mode });
    await expect.poll(() => app.isDark()).toBe(mode === "dark");
    const painted = await app.page.evaluate(
      (keys) =>
        Object.fromEntries(
          keys.map((key) => [
            key,
            getComputedStyle(document.documentElement)
              .getPropertyValue(`--color-${key}`)
              .trim(),
          ]),
        ),
      Object.keys(DEFAULT_THEME_COLORS[mode]),
    );
    expect(painted).toEqual(DEFAULT_THEME_COLORS[mode]);
  }
  await app.screenshot("theme-default-colors");
});
