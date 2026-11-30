import { expect, SETTINGS, test, type AetherApp } from "../app";

const FILES = {
  "Projects.md": "# Projects\n\nEverything I build",
  "Projects/Aether.md": "# Aether\n\nThe notes app",
  "Projects/Aether/Mobile.md": "# Mobile\n\nThe phone layout",
  "Inbox.md": "# Inbox\n\nTo sort",
  [SETTINGS]: JSON.stringify({ pinnedPageIds: ["Projects/Aether"] }),
};

const title = (app: AetherApp) => app.editor.locator("h1").first();
const subPages = (app: AetherApp) =>
  app.page.getByRole("list", { name: "Sub-pages" });

test("home lists pins and top-level pages; pages open full screen with their sub-pages", async ({
  app,
}) => {
  await app.seed(FILES);
  const { page } = app;

  const pinned = page.getByRole("list", { name: "Pinned", exact: true });
  await expect(pinned.getByRole("button")).toHaveText([/^Aether/]);
  const pages = page.getByRole("list", { name: "Pages", exact: true });
  await expect(pages.getByRole("button", { name: /^Projects/ })).toBeVisible();
  await expect(pages.getByRole("button", { name: /^Inbox/ })).toBeVisible();
  await expect(
    pages.getByRole("button", { name: /Aether|Mobile/ }),
  ).toHaveCount(0);
  await app.screenshot("home");

  await pages.getByRole("button", { name: /^Projects/ }).tap();
  await expect(title(app)).toHaveText("Projects");
  await expect(
    page.getByRole("list", { name: "Pinned", exact: true }),
  ).toBeHidden();
  await expect(subPages(app).getByRole("button")).toHaveText([/^Aether/]);
  await app.screenshot("page");

  await subPages(app).getByRole("button", { name: "Aether" }).tap();
  await expect(title(app)).toHaveText("Aether");
  await subPages(app).getByRole("button", { name: "Mobile" }).tap();
  await expect(title(app)).toHaveText("Mobile");
  await expect(subPages(app)).toBeHidden();
  await app.screenshot("sub-page");

  // The on-screen Back goes up one level too
  await page.getByRole("button", { name: "Back" }).tap();
  await expect(title(app)).toHaveText("Aether");
});

test("system Back goes up one level, and leaves the app from home", async ({
  app,
}) => {
  await app.seed(FILES);
  const { page } = app;
  // At home, Back is Android's: it closes the app
  expect(await app.pressBack()).toBe(false);

  await page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: /^Projects/ })
    .tap();
  await subPages(app).getByRole("button", { name: "Aether" }).tap();
  await subPages(app).getByRole("button", { name: "Mobile" }).tap();
  await expect(title(app)).toHaveText("Mobile");

  await expect.poll(() => app.pressBack()).toBe(true);
  await expect(title(app)).toHaveText("Aether");
  await app.screenshot("back-to-parent");
  expect(await app.pressBack()).toBe(true);
  await expect(title(app)).toHaveText("Projects");
  expect(await app.pressBack()).toBe(true);
  await expect(
    page.getByRole("list", { name: "Pages", exact: true }),
  ).toBeVisible();
  await expect(app.editor).toBeHidden();
  await app.screenshot("back-to-home");

  await expect.poll(() => app.pressBack()).toBe(false);
});

test("desktop-only UI is not on the phone", async ({ app }) => {
  await app.seed(FILES);
  const { page } = app;
  await expect(app.sidebar).toHaveCount(0);

  await page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: /^Inbox/ })
    .tap();
  await expect(title(app)).toHaveText("Inbox");
  // Touching a block on the phone moved it: the drag handle stays off
  await app.editor.getByText("To sort").tap();
  await expect(page.getByRole("button", { name: "Block actions" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("tablist", { name: "Open pages" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Copy and export" }),
  ).toHaveCount(0);
  await app.screenshot("page-without-desktop-ui");
});

test("drilling in slides the screen in from the right, Back from the left, and reduced motion keeps it still", async ({
  app,
}) => {
  // Records where the shell's slides start, as they finish too fast to
  // catch in flight
  await app.page.addInitScript(() => {
    const slides: string[] = [];
    // oxlint-disable-next-line typescript/unbound-method -- the proxy passes the element through as `this`
    Element.prototype.animate = new Proxy(Element.prototype.animate, {
      apply(animate, element: Element, args: Parameters<Element["animate"]>) {
        const [keyframes] = args;
        if (
          element.matches("[data-mobile-shell]") &&
          Array.isArray(keyframes)
        ) {
          slides.push(String(keyframes[0].transform));
          document.documentElement.dataset.slides = slides.join(",");
        }
        return Reflect.apply(animate, element, args);
      },
    });
  });
  await app.seed(FILES);
  const { page } = app;
  const slides = async () =>
    (
      await page.evaluate(() => document.documentElement.dataset.slides ?? "")
    ).split(",");

  await page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: /^Projects/ })
    .tap();
  await expect(title(app)).toHaveText("Projects");
  await subPages(app).getByRole("button", { name: "Aether" }).tap();
  await expect(title(app)).toHaveText("Aether");
  await page.getByRole("button", { name: "Back" }).tap();
  await expect(title(app)).toHaveText("Projects");
  await expect
    .poll(slides)
    .toEqual(["translateX(100%)", "translateX(100%)", "translateX(-30%)"]);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Back" }).tap();
  await expect(
    page.getByRole("list", { name: "Pages", exact: true }),
  ).toBeVisible();
  expect(await slides()).toHaveLength(3);
});
