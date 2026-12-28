import { defineConfig, devices } from "@playwright/test";
import { chrome, sharedConfig } from "./playwright.config.js";

/** Makes the pictures for shared links (see scripts/sharePictures.ts) */
export default defineConfig({
  ...sharedConfig,
  testDir: "scripts",
  testMatch: "sharePictures.ts",
  use: {
    ...sharedConfig.use,
    ...devices["Desktop Chrome"],
    ...chrome,
    // 4 times this in pixels, which is the size that the page's HTML gives (og:image:width)
    viewport: { width: 600, height: 315 },
    deviceScaleFactor: 4,
  },
});
