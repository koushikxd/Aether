import { expect, test, type AetherApp } from "../app";

const REPO = "https://github.com/me/notes.git";

async function fillCloneForm(app: AetherApp) {
  const { page } = app;
  await page.getByLabel("Repository URL").fill(REPO);
  await page.getByLabel("Access token").fill("github_pat_secret");
  await page.getByLabel("Name", { exact: true }).fill("Ada Lovelace");
  await page.getByLabel("Email", { exact: true }).fill("ada@example.com");
}

test("cloning a repository opens it as the workspace", async ({ app }) => {
  await app.bootWithoutWorkspace({ "Welcome.md": "# Welcome\n\nHello" });
  await expect(
    app.page.getByRole("heading", { name: "Clone your workspace" }),
  ).toBeVisible();
  await fillCloneForm(app);
  await app.screenshot("clone-form");

  await app.page.getByRole("button", { name: "Clone" }).tap();

  await expect(
    app.page
      .getByRole("list", { name: "Pages", exact: true })
      .getByText("Welcome"),
  ).toBeVisible();
  expect(await app.gitAccount()).toEqual({
    gitToken: "github_pat_secret",
    gitAuthor: { name: "Ada Lovelace", email: "ada@example.com" },
  });
  const [clone] = await app.calls("git_clone_workspace");
  expect(clone.args.url).toBe(REPO);
  await app.screenshot("cloned-home");
});

test("a failed clone shows why and keeps the form", async ({ app }) => {
  await app.bootWithoutWorkspace();
  await app.fail(
    "git_clone_workspace",
    "GitHub refused the token. Check that it has Contents read and write access to this repository.",
  );
  await fillCloneForm(app);

  await app.page.getByRole("button", { name: "Clone" }).tap();

  await expect(app.page.getByRole("alert")).toHaveText(
    "GitHub refused the token. Check that it has Contents read and write access to this repository.",
  );
  await expect(app.page.getByLabel("Repository URL")).toHaveValue(REPO);
  expect(await app.calls("set_workspace")).toEqual([]);
  await app.screenshot("clone-failed");
});

test("the form sets each field's keyboard, and Clone sits at the bottom", async ({
  app,
}) => {
  await app.bootWithoutWorkspace();
  const { page } = app;
  const url = page.getByLabel("Repository URL");
  await expect(url).toHaveAttribute("type", "url");
  await expect(url).toHaveAttribute("autocapitalize", "none");
  await expect(url).toHaveAttribute("autocorrect", "off");
  await expect(url).toHaveAttribute("spellcheck", "false");
  await expect(url).toHaveAttribute("enterkeyhint", "next");
  const token = page.getByLabel("Access token");
  await expect(token).toHaveAttribute("autocomplete", "off");
  await expect(token).toHaveAttribute("enterkeyhint", "next");
  const email = page.getByLabel("Email", { exact: true });
  await expect(email).toHaveAttribute("type", "email");
  await expect(email).toHaveAttribute("enterkeyhint", "go");

  const clone = (await page
    .getByRole("button", { name: "Clone" })
    .boundingBox())!;
  expect(clone.y + clone.height).toBeGreaterThan(
    page.viewportSize()!.height - 40,
  );
  await fillCloneForm(app);
  await app.screenshotThemes("clone");
});
