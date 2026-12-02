import { expect, SETTINGS, test, type AetherApp } from "./app";

async function openAppearance(app: AetherApp) {
  await app.openSettings();
  await app.page.getByRole("button", { name: /^Appearance/ }).click();
}

test("reset unsets every appearance setting, custom colors included", async ({
  app,
}) => {
  await app.seed({
    "Home.md": "# Home\n",
    [SETTINGS]: JSON.stringify({
      theme: { mode: "system" },
      customColorsLight: { bg: "#ffeeee" },
    }),
  });
  await openAppearance(app);

  const reset = app.page.getByRole("button", { name: "Reset appearance" });
  await reset.click();
  await expect
    .poll(() => app.settings())
    .toMatchObject({
      editorFont: null,
      textDirection: null,
      editorWidth: null,
      interfaceZoom: null,
      customEditorWidthPx: null,
      sidebarWidthPx: null,
      customColorsLight: null,
      customColorsDark: null,
    });
  await expect(reset).toBeHidden();
  await app.screenshot("appearance-after-reset");
});

test("a failed appearance write says why", async ({ app }) => {
  await app.seed({ "Home.md": "# Home\n" });
  await openAppearance(app);
  await app.fail("patch_settings", "The settings file is read-only.");

  await app.page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(
    app.page.getByText("The settings file is read-only."),
  ).toBeVisible();
  await app.screenshot("appearance-write-failed");
});

test("a color written by hand in any CSS form keeps its opacity in the picker", async ({
  app,
}) => {
  await app.seed({
    "Home.md": "# Home\n",
    [SETTINGS]: JSON.stringify({
      theme: { mode: "light" },
      customColorsLight: {
        bg: "hsla(0, 0%, 100%, 0.5)",
        text: "#f008",
      },
    }),
  });
  await openAppearance(app);
  await app.page.getByText("Customize colors").click();
  const background = app.page.getByRole("button", {
    name: "Pick background color",
    exact: true,
  });
  const text = app.page.getByRole("button", {
    name: "Pick text color",
    exact: true,
  });
  const opacity = app.page
    .locator("div:has(> .react-colorful)")
    .getByRole("spinbutton");

  await background.click();
  await expect(opacity).toHaveValue("50");
  await app.screenshot("hsla-color-opacity");
  await background.click();
  await text.click();
  await expect(opacity).toHaveValue("53");
});
