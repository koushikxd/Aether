import { expect, test } from "../app";

test("the page's sheet counts its backlinks, lists them, and a tap opens one", async ({
  app,
}) => {
  await app.seed({
    "Plan.md": "# Plan\n\nShip it.\n",
    "Home.md": "# Home\n\nRead the [plan](Plan.md) today\n",
  });
  await app.open("Plan");
  const title = app.editor.locator("h1").first();
  await expect(title).toHaveText("Plan");

  await app.page.getByRole("button", { name: "More options" }).tap();
  await app.page.getByRole("button", { name: "1 backlink" }).tap();
  const sheet = app.page.getByRole("dialog", { name: "1 backlink" });
  await expect(sheet.getByRole("listitem")).toHaveText([
    /^Home\s*Read the plan today$/,
  ]);

  await sheet.getByRole("button", { name: "Home" }).tap();
  await expect(title).toHaveText("Home");
  await app.page.getByRole("button", { name: "More options" }).tap();
  await expect(app.page.getByRole("button", { name: "Pin" })).toBeVisible();
  await expect(app.page.getByRole("button", { name: /backlink/ })).toHaveCount(
    0,
  );
});
