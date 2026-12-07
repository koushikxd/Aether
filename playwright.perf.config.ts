import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:1420";

export default defineConfig({
  testDir: "tests/perf",
  outputDir: "test-results/perf",
  workers: 1,
  reporter: [
    ["list"],
    ["json", { outputFile: "test-results/perf-results.json" }],
  ],
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    trace: "off",
    screenshot: "on",
  },
  webServer: {
    command: "bun run dev",
    url: baseURL,
    reuseExistingServer: true,
  },
});
