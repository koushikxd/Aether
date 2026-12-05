import { expect, test, VAULT_KEY as KEY, type AetherApp } from "./app";

const OTHER_KEY = "aether-key-YS1kaWZmZXJlbnQta2V5LWZvci10ZXN0cy0xMjM0NTY";

function lockIcon(app: AetherApp, row: string) {
  return app.row(row).locator("[data-private-icon]");
}

test("Select private pages: search, parent cascade, and Make private", async ({
  app,
}) => {
  await app.seedVault({ key: KEY, unlocked: true });
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.openSettings();
  await app.pickFile(["/Users/me/Downloads/Export.zip"]);
  await app.page.getByRole("button", { name: "Import from Notion" }).click();
  const dialog = app.page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect.poll(() => app.calls("import_notion")).toHaveLength(1);
  await app.page.evaluate(() =>
    window.aetherFake?.finishNotionImport?.(
      {
        "Projects.md": "# Projects\n",
        "Projects/Alpha.md": "# Alpha\n",
        "Projects/Alpha/Specs.md": "# Specs\n",
        "Projects/Beta.md": "# Beta\n",
        "Journal.md": "# Journal\n",
        "Journal/Monday.md": "# Monday\n",
      },
      {
        ids: [
          "Projects",
          "Projects/Alpha",
          "Projects/Alpha/Specs",
          "Projects/Beta",
          "Journal",
          "Journal/Monday",
        ],
        pages: 6,
        images: 0,
        files: 0,
        skipped: [],
      },
    ),
  );
  await dialog.getByRole("button", { name: "Select private pages" }).click();

  const box = (name: string) => dialog.getByRole("checkbox", { name });
  await expect(box("Projects")).not.toBeChecked();
  await expect(box("Journal")).not.toBeChecked();
  await expect(box("Alpha")).toBeHidden();

  const search = dialog.getByPlaceholder("Search pages");
  await search.fill("spec");
  await expect(box("Specs")).toBeVisible();
  await expect(box("Alpha")).toBeVisible();
  await expect(box("Projects")).toBeVisible();
  await expect(box("Beta")).toBeHidden();
  await expect(box("Journal")).toBeHidden();
  await box("Specs").check();
  await search.fill("");

  await dialog.getByRole("button", { name: "Expand Projects" }).click();
  await dialog.getByRole("button", { name: "Expand Journal" }).click();
  await box("Monday").check();
  await box("Projects").check();
  for (const name of ["Alpha", "Beta"]) {
    await expect(box(name)).toBeChecked();
    await expect(box(name)).toBeDisabled();
  }
  await expect(box("Journal")).not.toBeChecked();
  await expect(box("Journal")).toBeEnabled();
  await app.screenshot("private-page-picker");

  await dialog.getByRole("button", { name: "Make 5 pages private" }).click();
  await expect(dialog).toBeHidden();

  await app.closeSettings();
  for (const name of ["Projects", "Alpha", "Journal"]) await app.expand(name);
  for (const name of ["Projects", "Alpha", "Specs", "Beta", "Monday"]) {
    await expect(lockIcon(app, name)).toBeVisible();
  }
  await expect(lockIcon(app, "Journal")).toHaveCount(0);
});

test("sidebar: lock icons, Make private, Make public only on roots with a confirmation", async ({
  app,
}) => {
  await app.seedVault({ key: KEY, unlocked: true, privateRoots: ["Finance"] });
  await app.seed({
    "Finance.md": "# Finance\n",
    "Finance/Bank.md": "# Bank\n",
    "Ideas.md": "# Ideas\n",
  });
  await app.expand("Finance");
  await expect(lockIcon(app, "Finance")).toBeVisible();
  await expect(lockIcon(app, "Bank")).toBeVisible();
  await expect(lockIcon(app, "Ideas")).toHaveCount(0);

  await app.row("Bank").click({ button: "right" });
  const inherited = app.page.getByRole("menuitem", { name: /Make public/ });
  await expect(inherited).toHaveAttribute("aria-disabled", "true");
  await expect(inherited).toContainText("Finance is private");
  await app.page.keyboard.press("Escape");

  await app.rowMenu("Ideas", "Make private");
  await expect(lockIcon(app, "Ideas")).toBeVisible();

  await app.row("Finance").click({ button: "right" });
  await app.page.getByRole("menuitem", { name: "Make public" }).click();
  const confirm = app.page.getByRole("alertdialog");
  await expect(confirm).toContainText(
    "On the next commit, this page and its sub-pages are committed without encryption, and the next sync sends them to the remote. Git history keeps that copy even if you make the page private again.",
  );
  await app.screenshot("make-public-confirm");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(lockIcon(app, "Finance")).toBeVisible();

  await app.row("Finance").click({ button: "right" });
  await app.page.getByRole("menuitem", { name: "Make public" }).click();
  await confirm.getByRole("button", { name: "Make public" }).click();
  await expect(lockIcon(app, "Finance")).toHaveCount(0);
  await expect(lockIcon(app, "Bank")).toHaveCount(0);
  await expect(lockIcon(app, "Ideas")).toBeVisible();
});

test("Make private on a page whose new title is not saved yet marks the renamed page", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seedVault({ key: KEY, unlocked: true });
  await app.seed({ "Ideas.md": "# Ideas\n\nA garden\n" });
  await app.open("Ideas");
  await app.typeAtEnd("Ideas", " Two");
  await app.rowMenu("Ideas", "Make private");
  await expect(lockIcon(app, "Ideas Two")).toBeVisible();
  expect(await app.calls("vault_set_private")).toEqual([
    expect.objectContaining({
      args: expect.objectContaining({ ids: ["Ideas Two"] }),
    }),
  ]);
});

test("Make private whose key is generated while the new title saves marks the renamed page", async ({
  app,
}) => {
  await app.page.clock.install();
  await app.seed({ "Ideas.md": "# Ideas\n\nA garden\n" });
  await app.open("Ideas");
  await app.typeAtEnd("Ideas", " Two");
  await app.rowMenu("Ideas", "Make private");
  const dialog = app.page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Generate key" }).click();
  await app.page.clock.runFor(1000);
  await expect.poll(() => app.file("Ideas Two.md")).toBeDefined();
  await dialog.getByLabel("I saved this key somewhere safe").check();
  await dialog.getByRole("button", { name: "Done" }).click();

  await expect(lockIcon(app, "Ideas Two")).toBeVisible();
  expect(await app.calls("vault_set_private")).toEqual([
    expect.objectContaining({
      args: expect.objectContaining({ ids: ["Ideas Two"] }),
    }),
  ]);
});

test("after a workspace switch, the old workspace's private pages are not shown as private", async ({
  app,
}) => {
  await app.seedVault({ key: KEY, unlocked: true, privateRoots: ["Finance"] });
  await app.seed({ "Finance.md": "# Finance\n", "Ideas.md": "# Ideas\n" });
  await expect(lockIcon(app, "Finance")).toBeVisible();

  await app.fail("vault_status", "The vault state is damaged.");
  await app.emit("set-workspace", "/Users/me/Other");
  await expect.poll(() => app.calls("set_workspace")).toHaveLength(1);
  await expect(app.page.getByText("The vault state is damaged.")).toBeVisible();
  await expect(lockIcon(app, "Finance")).toHaveCount(0);
});

test("Make private without a key generates one first, then marks the page", async ({
  app,
}) => {
  await app.seed({ "Ideas.md": "# Ideas\n", "Plan.md": "# Plan\n" });
  await app.rowMenu("Ideas", "Make private");

  const dialog = app.page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Generate key" }).click();
  await expect(dialog.locator("[data-vault-key]")).toHaveText(/^aether-key-/);
  await dialog.getByLabel("I saved this key somewhere safe").check();
  await app.screenshot("inline-generate-key");
  expect(await app.calls("vault_set_private")).toEqual([]);
  await dialog.getByRole("button", { name: "Done" }).click();

  await expect(lockIcon(app, "Ideas")).toBeVisible();
  await expect(lockIcon(app, "Plan")).toHaveCount(0);
});

test("settings card: Done waits for the saved-key checkbox, then Show key shows it", async ({
  app,
}) => {
  await app.seed({ "Plan.md": "# Plan\n" });
  await app.openSettings();
  const card = app.page.locator("section", {
    has: app.page.getByRole("heading", { name: "Private Pages" }),
  });
  await card.getByRole("button", { name: "Generate key" }).click();

  const dialog = app.page.getByRole("alertdialog");
  const key = dialog.locator("[data-vault-key]");
  await expect(key).toHaveText(/^aether-key-/);
  const generated = (await key.textContent()) ?? "";
  await expect(dialog).toContainText(
    "Store this key somewhere safe, like a password manager. Without it, private pages cannot be opened on another device or recovered.",
  );
  await dialog.getByRole("button", { name: "Copy" }).click();
  await expect.poll(() => app.clipboard()).toBe(generated);

  const done = dialog.getByRole("button", { name: "Done" });
  await expect(done).toBeDisabled();
  await app.screenshot("generate-key-unconfirmed");
  await dialog.getByLabel("I saved this key somewhere safe").check();
  await done.click();
  await expect(dialog).toBeHidden();

  await expect(card.getByRole("button", { name: "Generate key" })).toHaveCount(
    0,
  );
  await card.getByRole("button", { name: "Show key" }).click();
  await expect(dialog.locator("[data-vault-key]")).toHaveText(generated);
});

test("a sync that brings another device's private pages shows the locked banner", async ({
  app,
}) => {
  await app.seedVault({
    key: KEY,
    unlocked: false,
    arrivesOnPull: true,
    lockedFiles: { "Finance.md": "# Finance\n" },
  });
  await app.seed({ "Ideas.md": "# Ideas\n" });

  const banner = app.sidebar
    .getByRole("status")
    .filter({ hasText: "Private pages locked" });
  const sync = app.page.getByRole("button", { name: "Sync" });
  await expect(sync).toBeVisible();
  await expect(banner).toHaveCount(0);
  await sync.click();
  await expect(banner).toBeVisible();
  await app.screenshot("locked-banner-after-sync");
});

test("a locked device shows one banner, and entering the key unlocks the pages", async ({
  app,
}) => {
  await app.seedVault({
    key: KEY,
    unlocked: false,
    lockedFiles: {
      "Finance.md": "# Finance\n",
      "Finance/Bank.md": "# Bank\n",
    },
  });
  await app.seed({ "Ideas.md": "# Ideas\n" });

  const banner = app.sidebar
    .getByRole("status")
    .filter({ hasText: "Private pages locked" });
  await expect(banner).toBeVisible();
  await expect(app.row("Finance")).toHaveCount(0);
  await app.screenshot("locked-banner");
  await banner.getByRole("button", { name: "Enter key" }).click();

  const dialog = app.page.getByRole("alertdialog");
  await dialog.getByLabel("Key").fill("aether-key-wrong");
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(dialog.getByRole("alert")).not.toBeEmpty();
  await expect(app.row("Finance")).toHaveCount(0);
  await dialog.getByLabel("Key").fill(OTHER_KEY);
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(dialog.getByRole("alert")).not.toBeEmpty();
  await expect(app.row("Finance")).toHaveCount(0);

  await dialog.getByLabel("Key").fill(KEY);
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(dialog).toBeHidden();
  await expect(banner).toHaveCount(0);
  await expect(app.row("Finance")).toBeVisible();
  await app.expand("Finance");
  await expect(app.row("Bank")).toBeVisible();
});

test("Export workspace asks whether to include private pages, off by default", async ({
  app,
}) => {
  await app.seedVault({ key: KEY, unlocked: true, privateRoots: ["Finance"] });
  await app.seed({ "Finance.md": "# Finance\n", "Ideas.md": "# Ideas\n" });
  await app.openSettings();

  const exportButton = app.page.getByRole("button", {
    name: "Export workspace",
  });
  const dialog = app.page.getByRole("alertdialog");
  const include = dialog.getByLabel("Include private pages (unencrypted)");

  await exportButton.click();
  await expect(include).not.toBeChecked();
  await app.screenshot("export-workspace-dialog");
  await dialog.getByRole("button", { name: "Export zip", exact: true }).click();
  await expect(dialog).toBeHidden();

  await exportButton.click();
  await include.check();
  await dialog.getByRole("button", { name: "Export zip", exact: true }).click();

  await expect.poll(() => app.calls("export_workspace_zip")).toHaveLength(2);
  expect(
    (await app.calls("export_workspace_zip")).map((call) => call.args),
  ).toEqual([
    {
      includePrivate: false,
      dest: "/Users/me/Desktop/workspace.zip",
    },
    {
      includePrivate: true,
      dest: "/Users/me/Desktop/workspace.zip",
    },
  ]);
});

test("Edit with AI is offered on public pages only, since AI tools send the page off the device", async ({
  app,
}) => {
  await app.page.addInitScript(() => {
    window.aetherFakeIntegrations = { aiClis: ["claude"] };
  });
  await app.seedVault({ key: KEY, unlocked: true, privateRoots: ["Finance"] });
  await app.seed({
    "Finance.md": "# Finance\n",
    "Finance/Bank.md": "# Bank\n",
    "Ideas.md": "# Ideas\n",
  });
  const editWithAi = app.menu
    .getByRole("button")
    .filter({ hasText: "Edit with AI" });

  await app.expand("Finance");
  await app.openRow("Ideas");
  await app.openMenu();
  await expect(editWithAi).toBeVisible();
  await app.page.keyboard.press("Escape");

  for (const row of ["Finance", "Bank"]) {
    await app.openRow(row);
    await app.openMenu();
    await expect(app.menu.getByRole("button").first()).toBeVisible();
    await expect(editWithAi).toHaveCount(0);
    await app.screenshot(`no-ai-on-private-${row}`);
    await app.page.keyboard.press("Escape");
  }
});
