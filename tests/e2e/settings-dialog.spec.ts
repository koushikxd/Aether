import type { Locator } from "@playwright/test";
import { expect, test, type AetherApp } from "./app";
import { SETTINGS_SECTIONS } from "../../src/components/settings/search";
import { SETTINGS_TABS } from "../../src/components/settings/tabs";

const dialog = (app: AetherApp) =>
  app.page.getByRole("dialog", { name: "Settings" });

async function expectAtTop(app: AetherApp, heading: Locator) {
  const content = dialog(app).locator("[data-settings-content]");
  await expect
    .poll(async () => {
      const top = (await heading.boundingBox())?.y ?? Infinity;
      const contentTop = (await content.boundingBox())?.y ?? 0;
      return top - contentTop;
    })
    .toBeLessThan(48);
}

test("Settings opens over the page and closes with Esc, a click outside, or Cmd+,", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  const settings = dialog(app);

  await app.openSettings();
  await expect(settings).toBeVisible();
  await expect(app.sidebar.getByText("Home", { exact: true })).toBeVisible();
  await app.screenshot("settings-dialog");
  await app.page.keyboard.press("Escape");
  await expect(settings).toBeHidden();

  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(settings).toBeVisible();
  await app.page.mouse.click(8, 8);
  await expect(settings).toBeHidden();

  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(settings).toBeVisible();
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(settings).toBeHidden();
});

test("/ searches Settings and opens the section picked", async ({ app }) => {
  await app.seed({ "Home.md": "# Home\n" });
  const settings = dialog(app);
  const search = settings.getByPlaceholder("Search");

  await app.openSettings();
  await app.page.keyboard.press("/");
  await expect(search).toBeFocused();

  await app.page.keyboard.type("git");
  await expect(
    settings.getByRole("button", { name: "Version Control Workspace" }),
  ).toBeVisible();
  await expect(
    settings.getByRole("button", { name: /^Appearance/ }),
  ).toHaveCount(0);
  await app.screenshot("settings-search-results");
  await app.page.keyboard.press("Enter");
  await expectAtTop(
    app,
    settings.getByRole("heading", { name: "Version Control", exact: true }),
  );
  await expect(search).toHaveValue("");

  await search.fill("line height");
  await settings.getByRole("button", { name: "Typography Appearance" }).click();
  await expectAtTop(
    app,
    settings.getByRole("heading", { name: "Typography", exact: true }),
  );

  await search.fill("zzzz");
  await expect(settings.getByText("No settings match")).toBeVisible();

  await app.page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(settings).toBeVisible();
  await app.page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
});

test("Esc in a settings field leaves the field, not Settings", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  const settings = dialog(app);
  const field = settings.getByPlaceholder("node_modules", { exact: true });

  await app.openSettings();
  await field.fill("Archive");
  await app.page.keyboard.press("Escape");
  await expect(settings).toBeVisible();
  await expect(field).not.toBeFocused();
  await app.page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
});

test("a field typed in saves when Cmd+, or a click outside closes Settings", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  const template = dialog(app).getByPlaceholder("Untitled");

  await app.page.keyboard.press("ControlOrMeta+Comma");
  await template.fill("Note {date}");
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(dialog(app)).toBeHidden();
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(template).toHaveValue("Note {date}");

  await template.fill("Draft {counter}");
  await app.page.mouse.click(8, 8);
  await expect(dialog(app)).toBeHidden();
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(template).toHaveValue("Draft {counter}");
});

test("a field typed in saves when Cmd+2 switches the Settings tab", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  const template = dialog(app).getByPlaceholder("Untitled");

  await app.page.keyboard.press("ControlOrMeta+Comma");
  await template.fill("Note {date}");
  await app.page.keyboard.press("ControlOrMeta+2");
  await expect(template).toBeHidden();
  await app.page.keyboard.press("ControlOrMeta+1");
  await expect(template).toHaveValue("Note {date}");
});

test("closing Settings leaves a default name changed elsewhere alone", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  const template = dialog(app).getByPlaceholder("Untitled");
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(template).toHaveValue("Untitled");

  const reads = (await app.calls("get_settings")).length;
  await app.writeExternally(
    ".aether/settings.json",
    JSON.stringify({ defaultPageName: "Note {date}" }),
  );
  await expect
    .poll(async () => (await app.calls("get_settings")).length)
    .toBeGreaterThan(reads);
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(dialog(app)).toBeHidden();
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(template).toHaveValue("Note {date}");
  expect(await app.calls("patch_settings")).toEqual([]);
});

test("closing Settings after a saved default name leaves a later change elsewhere alone", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  const template = dialog(app).getByPlaceholder("Untitled");
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await template.fill("Note {date}");
  await template.blur();
  await expect.poll(() => app.calls("patch_settings")).toHaveLength(1);

  const reads = (await app.calls("get_settings")).length;
  await app.writeExternally(
    ".aether/settings.json",
    JSON.stringify({ defaultPageName: "Draft {counter}" }),
  );
  await expect
    .poll(async () => (await app.calls("get_settings")).length)
    .toBeGreaterThan(reads);
  await app.page.keyboard.press("ControlOrMeta+Comma");
  await expect(dialog(app)).toBeHidden();
  expect(await app.calls("patch_settings")).toHaveLength(1);
  expect(await app.settings()).toMatchObject({
    defaultPageName: "Draft {counter}",
  });
});

test("a toast shown over Settings still takes clicks", async ({ app }) => {
  await app.seed({ "Home.md": "# Home\n" });
  await app.fail("plugin:updater|check", "boom");
  await app.openSettings();
  await dialog(app)
    .getByRole("button", { name: /^About/ })
    .click();
  await dialog(app).getByRole("button", { name: "Check for updates" }).click();

  const toast = app.page.locator("[data-sonner-toast]");
  await expect(toast).toContainText("Could not check for updates");
  await toast.click();
});

test("the command menu opens over Settings, and Esc returns to Settings", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n", "Ideas.md": "# Ideas\n" });
  const content = app.page.locator("[data-settings-content]");

  await app.openSettings();
  await app.openMenu();
  await expect(content).toBeVisible();
  await app.screenshot("command-menu-over-settings");
  await app.page.keyboard.press("Escape");
  await expect(app.menu).toBeHidden();
  await expect(content).toBeVisible();
  await app.page.keyboard.press("/");
  await expect(dialog(app).getByPlaceholder("Search")).toBeFocused();

  await app.openMenu();
  await app.page.keyboard.type("Ideas");
  await app.page.keyboard.press("Enter");
  await expect(content).toBeHidden();
  await expect(app.editor.locator("h1").first()).toHaveText("Ideas");
});

test("/ pressed as the command menu closes over Settings keeps the focus on Settings search", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  await app.openSettings();
  await app.openMenu();

  const focused = await app.page.evaluate(async () => {
    for (const key of ["Escape", "/"]) {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
      for (
        let i = 0;
        i < 10 && document.querySelector("[data-command-menu]");
        i++
      )
        await Promise.resolve();
      if (document.querySelector("[data-command-menu]"))
        throw new Error("The command menu did not close within a task");
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    return document.activeElement?.getAttribute("aria-label");
  });
  expect(focused).toBe("Search settings");
});

test("Edit with AI from the command menu over Settings leaves Settings for the page", async ({
  app,
}) => {
  await app.page.addInitScript(() => {
    window.aetherFakeIntegrations = { aiClis: ["claude"] };
  });
  await app.seed({ "Home.md": "# Home\n" });
  await app.open("Home");
  await app.openSettings();
  await app.openMenu();
  await app.menu
    .getByRole("button")
    .filter({ hasText: "Edit with AI" })
    .click();
  await app.menu.getByRole("button").filter({ hasText: "Claude Code" }).click();

  await expect(app.page.locator("[data-settings-content]")).toBeHidden();
  await expect(
    app.page.getByPlaceholder("Describe how to edit the current page..."),
  ).toBeFocused();
});

test("a held Esc that closes the command menu leaves Settings open", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  await app.openSettings();
  await app.openMenu();

  for (let i = 0; i < 4; i++) await app.page.keyboard.down("Escape");
  await app.page.keyboard.up("Escape");
  await expect(app.menu).toBeHidden();
  await expect(dialog(app)).toBeVisible();
});

test("every Settings search entry opens a heading that exists", async ({
  app,
}) => {
  await app.seed({ "Home.md": "# Home\n" });
  const settings = dialog(app);
  const search = settings.getByPlaceholder("Search");
  await app.openSettings();

  for (const section of SETTINGS_SECTIONS) {
    const tab = SETTINGS_TABS.find((t) => t.id === section.tab)?.label;
    await search.fill(section.title);
    await settings
      .getByRole("button", { name: `${section.title} ${tab}`, exact: true })
      .click();
    await expect(
      settings.getByRole("heading", { name: section.title, exact: true }),
    ).toBeInViewport();
  }
});
