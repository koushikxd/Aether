import type { Page } from "@playwright/test";
import { expect, test, type AetherApp } from "./app";
import type { FakeIntegrationsSeed } from "./fake-integrations";

async function openIntegrations(app: AetherApp, seed: FakeIntegrationsSeed) {
  await app.page.addInitScript((state) => {
    window.aetherFakeIntegrations = state;
  }, seed);
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.openSettings();
  await app.page.getByRole("button", { name: /^Integrations/ }).click();
}

function section(page: Page, heading: string) {
  return page.locator("section").filter({
    has: page.getByRole("heading", { name: heading, exact: true }),
  });
}

test("Install CLI tool and Install agent skill install both, then show them installed", async ({
  app,
}) => {
  await openIntegrations(app, {});
  const cli = section(app.page, "CLI Tool");
  const skill = section(app.page, "Agent Skill");
  await expect(skill).toContainText("Not installed");
  await app.screenshot("integrations-not-installed");

  await cli.getByRole("button", { name: "Install CLI tool" }).click();
  await expect(
    cli.getByRole("button", { name: "Uninstall CLI tool" }),
  ).toBeVisible();
  await expect(cli).toContainText("/opt/homebrew/bin/aether");

  await skill.getByRole("button", { name: "Install agent skill" }).click();
  await expect(skill).toContainText("Installed");
  await expect(skill.getByRole("button")).toHaveCount(0);
  await app.screenshot("integrations-installed");
});

test("an installed CLI and skill show as installed on open", async ({
  app,
}) => {
  await openIntegrations(app, { cli: true, skill: "installed" });
  const cli = section(app.page, "CLI Tool");
  const skill = section(app.page, "Agent Skill");
  await expect(
    cli.getByRole("button", { name: "Uninstall CLI tool" }),
  ).toBeVisible();
  await expect(skill).toContainText("Installed");
  await expect(skill.getByRole("button")).toHaveCount(0);
});

test("a skill that differs from this version offers Update agent skill", async ({
  app,
}) => {
  await openIntegrations(app, { skill: "update_available" });
  const skill = section(app.page, "Agent Skill");
  await expect(skill).toContainText("Update available");
  await app.screenshot("integrations-skill-update-available");

  await skill.getByRole("button", { name: "Update agent skill" }).click();
  await expect(skill).toContainText("Installed");
});

test("AI Providers names the command menu shortcut", async ({ app }) => {
  await openIntegrations(app, {});
  await expect(section(app.page, "AI Providers")).toContainText(
    /command menu \((⌘K|Ctrl\+K) while editing a page\)/,
  );
});

test("the CLI Tool section stays put while AI providers are detected", async ({
  app,
}) => {
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.openSettings();
  // Each check runs `which`, which can be slow
  await app.hold("ai_check_claude_cli");
  await app.page.getByRole("button", { name: /^Integrations/ }).click();
  const heading = app.page.getByRole("heading", { name: "CLI Tool" });
  await expect(heading).toBeVisible();
  const before = await heading.boundingBox();

  await app.release("ai_check_claude_cli");
  await expect(
    section(app.page, "AI Providers").getByRole("link", {
      name: "Install Claude Code",
    }),
  ).toBeVisible();
  expect(await heading.boundingBox()).toEqual(before);
  await app.screenshot("integrations-providers-detected");
});
