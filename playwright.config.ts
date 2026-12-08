import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:1420";

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results/e2e",
  fullyParallel: true,
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-results/e2e-report", open: "never" }],
    ["json", { outputFile: "test-results/e2e-results.json" }],
  ],
  use: {
    baseURL,
    trace: "on",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: "mobile/**",
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      testMatch: "mobile/**/*.spec.ts",
    },
  ],
  webServer: {
    command: "bun run dev",
    url: baseURL,
    reuseExistingServer: false,
  },
});
