import { expect, test, type AetherApp } from "../app";

// What the fake backend's plugin:app|version returns
const APP_VERSION = "1.0.1";
const REPO = "https://api.github.com/repos/koushikxd/Aether";
const ANDROID_TAGS = `${REPO}/git/matching-refs/tags/android-v`;
const APK =
  "https://github.com/koushikxd/Aether/releases/download/android-v1.10.0/Aether_1.10.0_android_arm64.apk";

/**
 * Makes GitHub hold the Android tags `tags` and publish the releases in
 * `published`. A tag without a published release is a draft, which GitHub
 * hides from anonymous requests.
 */
async function androidReleases(
  app: AetherApp,
  tags: string[],
  published: string[],
) {
  await app.page.route(ANDROID_TAGS, (route) =>
    route.fulfill({ json: tags.map((tag) => ({ ref: `refs/tags/${tag}` })) }),
  );
  await app.page.route(`${REPO}/releases/tags/*`, (route) => {
    const tag = route.request().url().split("/").pop() ?? "";
    if (!published.includes(tag)) {
      return route.fulfill({ status: 404, json: { message: "Not Found" } });
    }
    const version = tag.replace("android-v", "");
    return route.fulfill({
      json: {
        tag_name: tag,
        html_url: `https://github.com/koushikxd/Aether/releases/tag/${tag}`,
        assets: [
          {
            name: `Aether_${version}_android_arm64.apk`,
            browser_download_url: `https://github.com/koushikxd/Aether/releases/download/${tag}/Aether_${version}_android_arm64.apk`,
          },
        ],
      },
    });
  });
}

test("offers the newest Android release at launch and downloads its APK", async ({
  app,
}) => {
  // Listed in name order, where 1.9.0 sorts after 1.10.0
  const tags = ["android-v1.0.1", "android-v1.10.0", "android-v1.9.0"];
  await androidReleases(app, tags, tags);
  await app.page.clock.install();
  await app.seed({ "Inbox.md": "# Inbox\n\nTo sort" });
  await app.page.clock.runFor(3000);

  const toast = app.page.getByText("Aether 1.10.0 is available");
  await expect(toast).toBeVisible();
  await app.screenshotThemes("update-toast");
  await app.page.getByRole("button", { name: "Download" }).tap();
  expect((await app.calls("open_url_safe")).map((c) => c.args)).toEqual([
    { url: APK },
  ]);
});

test("Settings shows the version and checks for updates", async ({ app }) => {
  // The newer tag's release is still a draft, so the phone is up to date
  await androidReleases(
    app,
    [`android-v${APP_VERSION}`, "android-v1.0.2"],
    [`android-v${APP_VERSION}`],
  );
  await app.seed({ "Inbox.md": "# Inbox\n\nTo sort" });
  const { page } = app;
  await page.getByRole("button", { name: "Settings" }).tap();
  const row = page.getByRole("button", { name: /^Check for updates/ });
  await expect(row).toContainText(`Aether ${APP_VERSION}`);

  await row.tap();
  await expect(page.getByText("Aether is up to date")).toBeVisible();
  await app.screenshotThemes("updates-up-to-date");

  // Offline, the check says so instead of staying quiet as at launch
  await page.unroute(ANDROID_TAGS);
  await row.tap();
  await expect(
    page.getByText(
      "Could not reach GitHub to check for updates. Check your connection and try again.",
    ),
  ).toBeVisible();
  await app.screenshot("updates-offline");
});
