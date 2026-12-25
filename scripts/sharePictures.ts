/**
 * Makes the pictures that show with shared links, in src/public. The README also has the English one.
 * Run it with: npm run share-pictures
 */

import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { getLocationKey, type Rink } from "../src/public/rinkFilters.js";
import { expect, test } from "../tests/browser/site.js";
import savedRinks from "../tests/data/rinks.json" with { type: "json" };

const VIEW = { lat: 45.533, lng: -73.605, zoom: 12.4 };
/** How many of the rinks are open, since few of the saved ones are */
const OPEN_SHARE = 0.65;
/** When the rinks were updated, in hours: always today, whatever time it is now */
const UPDATED = { from: 6, to: 19.75 };

/** Gets a number from 0 to 1 that looks random, but is always the same for the same text */
function getFraction(text: string): number {
  return createHash("sha256").update(text).digest().readUInt32BE(0) / 2 ** 32;
}

/** Makes up the rinks' conditions. They only depend on the place, so both languages have the same. */
function withSampleConditions<T extends Rink>(rinks: readonly T[]): T[] {
  const counts = new Map<string | null, number>();
  return rinks.map((rink) => {
    const place = getLocationKey(rink);
    const count = counts.get(place) ?? 0;
    counts.set(place, count + 1);
    const hours =
      UPDATED.from + (UPDATED.to - UPDATED.from) * getFraction(`updated ${place} ${count}`);
    const updated = new Date();
    updated.setHours(0, Math.floor(hours * 60), 0, 0);
    return {
      ...rink,
      isOpen: getFraction(`open ${place} ${count}`) < OPEN_SHARE,
      lastUpdated: updated.toISOString(),
    };
  });
}

for (const lang of ["fr", "en"] as const) {
  test.describe(lang, () => {
    test.use({ locale: `${lang}-CA` }); // The names on Google's map are in the browser's language

    test(`share-${lang}.jpg`, async ({ site, page }) => {
      const rinks = {
        en: withSampleConditions(savedRinks.en),
        fr: withSampleConditions(savedRinks.fr),
      };
      await site.open(`/${lang}`, "canvas", { rinks });
      // The map goes to the visitor once they are located, so wait for that before moving it
      await expect(page.locator(".sidebar .rink-distance").first()).toBeVisible();
      await page.waitForTimeout(1_000);
      await site.moveMap(VIEW, VIEW.zoom);
      await page.waitForTimeout(3_000); // Google doesn't say when the names on the map are all there
      await page.screenshot({
        path: fileURLToPath(new URL(`../src/public/share-${lang}.jpg`, import.meta.url)),
        quality: 85,
      });
    });
  });
}
