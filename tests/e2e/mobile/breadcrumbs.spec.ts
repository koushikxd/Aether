import { expect, test, type AetherApp } from "../app";

const FILES = {
  "Projects.md": "# Projects\n\nEverything I build",
  "Projects/Aether.md": "# Aether\n\nThe notes app",
  "Projects/Aether/Mobile.md": "# Mobile\n\nThe phone layout",
  "Inbox.md": "# Inbox\n\nTo sort",
};

const title = (app: AetherApp) => app.editor.locator("h1").first();

async function openMobile(app: AetherApp) {
  const pages = app.page.getByRole("list", { name: "Pages", exact: true });
  await pages.getByRole("button", { name: /^Projects/ }).tap();
  await expect(title(app)).toHaveText("Projects");
  const subPages = app.page.getByRole("list", { name: "Sub-pages" });
  await subPages.getByRole("button", { name: "Aether" }).tap();
  await expect(title(app)).toHaveText("Aether");
  await subPages.getByRole("button", { name: "Mobile" }).tap();
  await expect(title(app)).toHaveText("Mobile");
}

async function openActions(app: AetherApp, name: string) {
  await app.page.getByRole("button", { name: "More options" }).tap();
  const sheet = app.page.getByRole("dialog", { name });
  await expect(sheet).toBeVisible();
  return sheet;
}

test("View breadcrumbs lists the page's path from the top, and a tap opens a parent", async ({
  app,
}) => {
  await app.seed(FILES);
  await openMobile(app);

  const sheet = await openActions(app, "Mobile");
  await sheet.getByRole("button", { name: "View breadcrumbs" }).tap();
  const path = app.page.getByRole("dialog", { name: "Breadcrumb" });
  await expect(path).toBeVisible();
  await expect(path.getByRole("listitem")).toHaveText([
    "Projects",
    "Aether",
    "Mobile",
  ]);
  const current = path.getByRole("listitem").last().getByRole("button");
  await expect(current).toHaveAttribute("aria-current", "page");
  await expect(current).toBeDisabled();
  await app.screenshotThemes("breadcrumbs");

  await path.getByRole("button", { name: "Projects" }).tap();
  await expect(path).toBeHidden();
  await expect(title(app)).toHaveText("Projects");
});

test("a top-level page has no View breadcrumbs item", async ({ app }) => {
  await app.seed(FILES);
  const pages = app.page.getByRole("list", { name: "Pages", exact: true });
  await pages.getByRole("button", { name: /^Inbox/ }).tap();
  await expect(title(app)).toHaveText("Inbox");

  const sheet = await openActions(app, "Inbox");
  await expect(sheet.getByRole("button", { name: "Pin" })).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "View breadcrumbs" }),
  ).toHaveCount(0);
});
