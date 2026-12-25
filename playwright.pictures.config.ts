import { defineConfig, devices } from "@playwright/test";
import { chrome, sharedConfig } from "./playwright.config.js";

/**
 * Makes the pictures for shared links (see scripts/sharePictures.ts). It loads the real Google Maps once
 * for each language, which counts towards Google's free 10,000 per month.
 */
export default defineConfig({
  ...sharedConfig,
  testDir: "scripts",
  testMatch: "sharePictures.ts",
  workers: 1,
  timeout: 60_000,
  use: {
    ...sharedConfig.use,
    ...devices["Desktop Chrome"],
    ...chrome,
    // Twice this in pixels, which is the size that the page's HTML gives (og:image:width)
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 2,
    contextOptions: { reducedMotion: "reduce" },
    permissions: ["geolocation"],
    geolocation: { latitude: 45.524, longitude: -73.584 }, // In the Plateau
  },
});
