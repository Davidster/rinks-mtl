/**
 * Whether the dots work on the real Google Maps, in each way of drawing them. The details are tested
 * in tests/page, with a fake Google Maps.
 */

import { getLonelyPlace } from "../data/places.js";
import { expect, PLACES, test } from "../browser/site.js";

const CLOSED = getLonelyPlace(PLACES, { isOpen: false });

const DRAWINGS = {
  canvas: { map: "VECTOR", canvases: 1, markers: 0 },
  raster: { map: "RASTER", canvases: 0, markers: PLACES.length },
  "no-canvas": { map: "VECTOR", canvases: 0, markers: PLACES.length },
} as const;

for (const drawing of ["canvas", "raster", "no-canvas"] as const) {
  test(`the real map's dots can be pressed (${drawing})`, async ({ site, page }) => {
    await site.open("/fr", drawing);
    await expect.poll(() => site.getDrawing()).toEqual(DRAWINGS[drawing]);

    await site.moveMap(CLOSED, 15);
    await site.pressMiddleOfMap();
    await expect(page.locator(".rink-popup-header h2:visible")).toHaveText([CLOSED.name]);
    await expect(page.locator(".rink-popup-actions a").last()).toBeInViewport({ ratio: 1 });
  });
}
