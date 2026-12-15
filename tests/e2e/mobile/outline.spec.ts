import { expect, test, type AetherApp } from "../app";

const filler = (name: string) =>
  Array.from({ length: 20 }, (_, i) => `${name} line ${i}`).join("\n\n");

const FILES = {
  "Guide.md": `# Guide\n\n## Setup\n\n${filler("Setup")}\n\n## Usage\n\n${filler("Usage")}`,
  "Inbox.md": "# Inbox\n\n## Only section\n\nTo sort",
};

async function openActions(app: AetherApp, name: string) {
  await app.page
    .getByRole("list", { name: "Pages", exact: true })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .tap();
  await expect(app.editor.locator("h1").first()).toHaveText(name);
  await app.page.getByRole("button", { name: "More options" }).tap();
  const sheet = app.page.getByRole("dialog", { name });
  await expect(sheet).toBeVisible();
  return sheet;
}

test("Outline lists the page's sections, marks the one in view, and a tap scrolls there", async ({
  app,
}) => {
  await app.seed(FILES);
  const sheet = await openActions(app, "Guide");
  await sheet.getByRole("button", { name: "Outline" }).tap();

  const outline = app.page.getByRole("dialog", { name: "Outline" });
  await expect(outline.getByRole("listitem")).toHaveText(["Setup", "Usage"]);
  await expect(outline.locator('[aria-current="location"]')).toHaveText(
    "Setup",
  );

  await outline.getByRole("button", { name: "Usage" }).tap();
  await expect(outline).toBeHidden();
  await expect(
    app.editor.getByRole("heading", { name: "Usage" }),
  ).toBeInViewport();
  await expect(
    app.editor.getByRole("heading", { name: "Setup" }),
  ).not.toBeInViewport();
});

test("a page with one section has no Outline item", async ({ app }) => {
  await app.seed(FILES);
  const sheet = await openActions(app, "Inbox");
  await expect(sheet.getByRole("button", { name: "Pin" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Outline" })).toHaveCount(0);
});
