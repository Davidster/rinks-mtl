/**
 * How smoothly the map moves on a slow phone, and whether the dots move with it.
 */

import { expect, PLACES, test } from "../browser/site.js";
import { showSquaresUnderDots, watchForRed } from "./sync.js";

// With one marker per dot instead of the canvas, it was 6 or 7
const MIN_MOVES_PER_SECOND = 20;

test("the map moves smoothly on a slow phone", async ({ site, page }) => {
  await site.open("/fr", "canvas");
  await site.moveMap({ lat: 45.53, lng: -73.62 }, 11);
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  const pan = async (): Promise<void> => {
    for (const distance of [220, -220]) {
      await session.send("Input.synthesizeScrollGesture", {
        x: 195 - distance / 2,
        y: 430,
        xDistance: distance,
        yDistance: 60 * Math.sign(distance),
        speed: 260,
        gestureSourceType: "touch",
      });
    }
  };

  await pan(); // Warms up
  const counting = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const map = window.testMap;
        const start = performance.now();
        let before = map?.getCenter();
        let moves = 0;
        const step = (): void => {
          const center = map?.getCenter();
          if (center && before && !center.equals(before)) {
            moves++;
          }
          before = center;
          if (document.title === "done") {
            resolve((1000 * moves) / (performance.now() - start));
          } else {
            requestAnimationFrame(step);
          }
        };
        requestAnimationFrame(step);
      })
  );
  await pan();
  await pan();
  await page.evaluate(() => (document.title = "done"));
  const movesPerSecond = Math.round(await counting);
  console.info(`  ${movesPerSecond} map movements per second, 6x slower than this computer`);
  expect(movesPerSecond).toBeGreaterThan(MIN_MOVES_PER_SECOND);
});

test("the dots stay on their spots during fast pinches", async ({ site, page }) => {
  // In light mode, the squares also show in the gaps between dots that touch. Dark mode has no gaps, and
  // places the dots in the same way.
  await page.emulateMedia({ colorScheme: "dark" });
  await site.open("/fr", "canvas");
  await showSquaresUnderDots(page, PLACES);
  for (const slowdown of [1, 4]) {
    const { frames, red } = await watchForRed(page, slowdown);
    expect(frames, "saw the pinch").toBeGreaterThan(10);
    expect(red, `red pixels in the worst frame, ${slowdown}x slower`).toBe(0);
  }

  await test.step("and this test would notice if they didn't", async () => {
    await page.addStyleTag({ content: ".dot-canvas { margin-left: 8px }" });
    const { red } = await watchForRed(page, 1);
    expect(red).toBeGreaterThan(100);
  });
});
