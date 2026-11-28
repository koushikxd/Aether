import { expect, test } from "./app";

test("boots, opens a page, and saves edits as markdown", async ({ app }) => {
  await app.seed({
    "Welcome.md": "# Welcome\n\nHello from the fake backend.\n",
    "Projects/Roadmap/Plan.md": "# Plan\n\nShip it.\n",
    "assets/logo.png": "fake-png-bytes",
  });

  await expect(app.sidebar.getByText("Welcome")).toBeVisible();
  await app.sidebar.getByText("Welcome").click();
  await expect(app.editor).toContainText("Hello from the fake backend.");

  await app.typeAtEnd("Hello from the fake backend.", " Edited in a test.");

  await expect
    .poll(() => app.file("Welcome.md"))
    .toBe("# Welcome\n\nHello from the fake backend. Edited in a test.");

  await app.reload();
  await app.sidebar.getByText("Welcome").click();
  await expect(app.editor).toContainText("Edited in a test.");

  await app.open("Projects/Roadmap/Plan");
  await expect(app.editor).toContainText("Ship it.");
  await app.screenshot("nested-page-open");
});
