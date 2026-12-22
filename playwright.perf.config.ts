import { defineConfig, devices } from "@playwright/test";
import { chrome, sharedConfig } from "./playwright.config.js";

/**
 * The tests that need the real Google Maps. Each one loads a map with the site's own key, which
 * counts towards Google's free 10,000 per month, so these don't run before every push.
 */
export default defineConfig({
  ...sharedConfig,
  testDir: "tests/perf",
  workers: 1, // Anything else running would change the results
  timeout: 60_000,
  projects: [{ name: "phone-chrome", use: { ...devices["Pixel 7"], ...chrome } }],
});
