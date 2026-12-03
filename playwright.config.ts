import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:1420";

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results/e2e",
  // One worker per core in CI; Playwright's default is half
  workers: process.env.CI ? "100%" : undefined,
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-results/e2e-report", open: "never" }],
    ["json", { outputFile: "test-results/e2e-results.json" }],
  ],
  use: {
    baseURL,
    trace: "on",
    screenshot: "on",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: "mobile/**",
    },
    // The Android phone layout: a touch screen and an Android user agent
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      testMatch: "mobile/**/*.spec.ts",
    },
  ],
  webServer: {
    command: "bun run dev",
    url: baseURL,
    reuseExistingServer: true,
  },
});
