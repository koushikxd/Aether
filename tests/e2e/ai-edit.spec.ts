import { expect, test, type AetherApp } from "./app";

async function editWithClaude(app: AetherApp, prompt: string) {
  await app.openMenu();
  await app.menu
    .getByRole("button")
    .filter({ hasText: "Edit with AI" })
    .click();
  await app.menu.getByRole("button").filter({ hasText: "Claude Code" }).click();
  await app.page
    .getByPlaceholder("Describe how to edit the current page...")
    .fill(prompt);
  await app.page.keyboard.press("Enter");
}

test("text typed just before Edit with AI is in the page the AI edits", async ({
  app,
}) => {
  await app.page.addInitScript(() => {
    window.aetherFakeIntegrations = { aiClis: ["claude"] };
  });
  await app.page.clock.install();
  await app.seed({ "Plan.md": "# Plan\n\nFirst line\n" });
  await app.open("Plan");
  await app.typeAtEnd("First line", " typed");

  await editWithClaude(app, "Add a line");

  await expect(app.editor).toContainText("Added by AI");
  await expect(app.editor).toContainText("First line typed");
  expect(await app.file("Plan.md")).toMatch(/First line typed\s+Added by AI/);
  await app.screenshot("ai-edit-keeps-typing");
});

test("Edit with AI right after a title edit edits the renamed page", async ({
  app,
}) => {
  await app.page.addInitScript(() => {
    window.aetherFakeIntegrations = { aiClis: ["claude"] };
  });
  await app.page.clock.install();
  await app.seed({ "Plan.md": "# Plan\n\nFirst line\n" });
  await app.open("Plan");
  await app.typeAtEnd("Plan", " B");

  await editWithClaude(app, "Add a line");

  await expect(app.editor).toContainText("Added by AI");
  expect(await app.file("Plan B.md")).toMatch(/Added by AI/);
});
