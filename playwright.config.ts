import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";

const desktop = { viewport: { width: 1280, height: 800 } };

/** Google's vector map needs a graphics card, which headless browsers don't use by default */
export const chrome = {
  channel: "chromium",
  launchOptions: {
    args: [
      "--enable-gpu",
      "--ignore-gpu-blocklist",
      ...(process.platform === "win32" ? ["--use-angle=d3d11"] : []),
    ],
  },
};

export const sharedConfig: PlaywrightTestConfig = {
  globalSetup: "./tests/browser/checkServer.ts",
  outputDir: "test-results",
  reporter: "list",
  use: {
    baseURL: "http://localhost:8080",
    locale: "fr-CA",
    timezoneId: "America/Toronto",
    screenshot: "only-on-failure",
  },
};

export default defineConfig({
  ...sharedConfig,
  testDir: "tests/browser",
  // One for each project, which runs its tests one by one: starting more browsers takes longer than that
  workers: 4,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  // Without the site's animations, which the tests would mostly spend their time waiting for
  use: { ...sharedConfig.use, contextOptions: { reducedMotion: "reduce" } },
  // "Safari" is only its engine, WebKit. Some of the iPhone's own bugs don't happen here.
  projects: [
    { name: "phone-chrome", use: { ...devices["Pixel 7"], ...chrome } },
    { name: "phone-safari", use: devices["iPhone 14"] },
    { name: "desktop-chrome", use: { ...devices["Desktop Chrome"], ...desktop, ...chrome } },
    { name: "desktop-safari", use: { ...devices["Desktop Safari"], ...desktop } },
  ],
});
