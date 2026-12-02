import { expect, test, type AetherApp } from "../app";

// What the fake backend's plugin:app|version returns
const APP_VERSION = "1.0.1";
const LATEST = "https://api.github.com/repos/koushikxd/Aether/releases/latest";
const APK =
  "https://github.com/koushikxd/Aether/releases/download/v1.1.0/Aether_1.1.0_android_arm64.apk";

/** Makes GitHub's latest release `tag`, with the assets a release uploads. */
async function releaseLatest(app: AetherApp, tag: string) {
  await app.page.route(LATEST, (route) =>
    route.fulfill({
      json: {
        tag_name: tag,
        html_url: `https://github.com/koushikxd/Aether/releases/tag/${tag}`,
        assets: [
          { name: "latest.json", browser_download_url: "https://x/latest" },
          { name: "Aether_1.1.0_android_arm64.apk", browser_download_url: APK },
        ],
      },
    }),
  );
}

test("offers a newer release at launch and downloads its APK", async ({
  app,
}) => {
  await releaseLatest(app, "v1.1.0");
  await app.page.clock.install();
  await app.seed({ "Inbox.md": "# Inbox\n\nTo sort" });
  await app.page.clock.runFor(3000);

  const toast = app.page.getByText("Aether 1.1.0 is available");
  await expect(toast).toBeVisible();
  await app.screenshotThemes("update-toast");
  await app.page.getByRole("button", { name: "Download" }).tap();
  expect((await app.calls("open_url_safe")).map((c) => c.args)).toEqual([
    { url: APK },
  ]);
});

test("Settings shows the version and checks for updates", async ({ app }) => {
  await releaseLatest(app, `v${APP_VERSION}`);
  await app.seed({ "Inbox.md": "# Inbox\n\nTo sort" });
  const { page } = app;
  await page.getByRole("button", { name: "Settings" }).tap();
  const row = page.getByRole("button", { name: /^Check for updates/ });
  await expect(row).toContainText(`Aether ${APP_VERSION}`);

  await row.tap();
  await expect(page.getByText("Aether is up to date")).toBeVisible();
  await app.screenshotThemes("updates-up-to-date");

  // Offline, the check says so instead of staying quiet as at launch
  await page.unroute(LATEST);
  await row.tap();
  await expect(
    page.getByText(
      "Could not reach GitHub to check for updates. Check your connection and try again.",
    ),
  ).toBeVisible();
  await app.screenshot("updates-offline");
});
