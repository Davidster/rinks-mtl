/**
 * The map's dots, with every way of drawing them. Google Maps is fake.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Camera } from "./fakeMaps.js";
import { ALL_PLACES, CLOSED, OPEN, PLACES, RINKS, Site } from "./site.js";

const OPEN_PLACES = PLACES.filter((place) => place.isOpen);

/** Shows the whole city */
const CITY: Camera = { center: { lat: 45.55, lng: -73.7 }, zoom: 9.5 };

/** Checks that the canvas has a dot on the exact spot of each of these places, and no others */
function assertDotsMatch(
  site: Site,
  places: readonly { readonly lat: number; readonly lng: number }[],
  camera: Camera
): void {
  const dots = [...site.getCanvasDots()];
  assert.equal(dots.length, places.length);
  for (const place of places) {
    const { x, y } = site.map.getPoint(place, camera);
    const distances = dots.map((dot) => Math.hypot(dot.x - x, dot.y - y));
    const closest = Math.min(...distances);
    assert.ok(closest < 1, `The closest dot to ${x}, ${y} is ${closest} pixels away`);
    dots.splice(distances.indexOf(closest), 1);
  }
}

test("the canvas has a dot on every place, also during fast pinches", async (t) => {
  const site = await Site.open(t, { hasAllRinks: true });
  assert.equal(ALL_PLACES.length, 145);
  for (const zoom of [9, 9.99, CITY.zoom]) {
    const camera = { ...CITY, zoom };
    site.map.moveCamera(camera);
    await site.settle();
    assertDotsMatch(site, ALL_PLACES, camera);
  }
  const greenCount = site.getCanvasDots().filter(({ svg }) => svg.includes("#12813c")).length;
  assert.equal(greenCount, ALL_PLACES.filter((place) => place.isOpen).length);

  // During fast pinches, Google draws frames before getCenter() and getZoom() know about them
  for (let step = 1; step <= 40; step++) {
    const camera = {
      center: { lat: CITY.center.lat + step * 0.0005, lng: CITY.center.lng - step * 0.0005 },
      zoom: CITY.zoom - step * 0.02,
    };
    site.map.drawFrame(camera);
    assertDotsMatch(site, ALL_PLACES, camera);
  }
  assert.equal(site.map.getZoom(), CITY.zoom);
});

test("the dots come back after the phone restarts its graphics, which makes them blank", async (t) => {
  const site = await Site.open(t, { isMobile: true });
  site.map.moveCamera(CITY);
  await site.settle();
  assertDotsMatch(site, PLACES, CITY);

  await site.loseCanvases();
  assertDotsMatch(site, PLACES, CITY);
  await site.press(site.id("show-open-only"));
  assertDotsMatch(site, OPEN_PLACES, CITY);
  await site.press(site.id("show-open-only"));
  assertDotsMatch(site, PLACES, CITY);
});

test("the mouse shows what can be clicked", async (t) => {
  const site = await Site.open(t);
  site.map.moveCamera({ center: CLOSED, zoom: 15 });
  site.map.hover(CLOSED);
  assert.ok(site.get("#map").title.includes(CLOSED.name));
  assert.equal(site.map.options.draggableCursor, "pointer");
  site.map.hover(CLOSED, 0, 60);
  assert.equal(site.get("#map").title, "");
  assert.equal(site.map.options.draggableCursor, null);
});

test("hovering a dot shows its park once, even with several rinks", async (t) => {
  const site = await Site.open(t);
  const park = RINKS.find(
    (rink, index) =>
      rink.lat !== undefined &&
      RINKS.some(
        ({ name, lat, lng }, i) =>
          i > index && name === rink.name && lat === rink.lat && lng === rink.lng
      )
  );
  assert.ok(park?.lat !== undefined && park.lng !== undefined);
  const position = { lat: park.lat, lng: park.lng };
  site.map.moveCamera({ center: position, zoom: 15 });
  site.map.hover(position);
  assert.equal(site.get("#map").title, park.name);
});

for (const drawing of ["canvas", "raster", "no-canvas"] as const) {
  const isCanvas = drawing === "canvas";

  for (const isMobile of [false, true]) {
    test(`${drawing}, ${isMobile ? "phone" : "computer"}: dots, clicks and filters`, async (t) => {
      const site = await Site.open(t, { drawing, isMobile });
      const reach = isMobile ? 12 : 2;
      const radius = 8;

      // Draws them in the right way
      assert.equal(site.getAll("#map .dot-canvas").length, isCanvas ? 1 : 0);
      assert.equal(site.markers.length, isCanvas ? 0 : PLACES.length);

      assert.ok(await site.pressNear(CLOSED), "Google doesn't open its own popup too");
      assert.equal(site.park, CLOSED.name);
      assert.match(site.parkText, /Fermée/);

      await site.pressNear(OPEN, 35); // Its word
      assert.equal(site.park, OPEN.name);
      assert.match(site.parkText, /Ouverte/);

      await site.pressNear(CLOSED, 0, radius + reach - 1);
      assert.equal(site.park, CLOSED.name, "Just beside a dot counts");
      await site.pressKey("Escape");
      assert.equal(site.park, null);
      assert.ok(!(await site.pressNear(CLOSED, 0, radius + reach + 1)));
      assert.equal(site.park, null, "A bit farther doesn't");

      await site.pressNear(CLOSED);
      assert.ok(!(await site.pressNear(CLOSED, 0, 100)));
      assert.equal(site.park, null, "Pressing the map elsewhere closes the details");

      await site.pressNear(CLOSED);
      assert.equal(site.park, CLOSED.name);
      await site.press(site.id("show-open-only"));
      assert.equal(site.park, CLOSED.name, "Filtering doesn't close the details");
      await site.pressKey("Escape");
      assert.equal(site.park, null);
      if (isCanvas) {
        site.map.moveCamera(CITY);
        await site.settle();
        assertDotsMatch(site, OPEN_PLACES, CITY);
      } else {
        assert.equal(site.markers.length, OPEN_PLACES.length);
      }
      await site.pressNear(CLOSED);
      assert.equal(site.park, null, "Dots that are filtered out can't be clicked");
      await site.pressNear(OPEN);
      assert.equal(site.park, OPEN.name);
    });
  }

  test(`${drawing}: the park whose details are open has a pin instead of its dot`, async (t) => {
    const site = await Site.open(t, { drawing });
    const getIcons = (): readonly string[] =>
      isCanvas
        ? site.getCanvasDots().map(({ svg }) => svg)
        : site.markers.map((marker) => decodeURIComponent(JSON.stringify(marker.getIcon())));
    const countPins = (): number => getIcons().filter((icon) => icon.includes("<path")).length;
    assert.equal(countPins(), 0);

    for (const [place, color] of [
      [CLOSED, "#747c84"],
      [OPEN, "#12813c"],
    ] as const) {
      await site.pressNear(place);
      await site.settle();
      assert.equal(countPins(), 1);
      if (isCanvas) {
        site.map.moveCamera(CITY);
        await site.settle();
        assertDotsMatch(site, PLACES, CITY); // The pin's tip is on the exact spot
        assert.match(site.getCanvasDots().at(-1)?.svg ?? "", /<path/, "On top of the others");
      }
      assert.equal(getIcons().length, PLACES.length);
      assert.ok(getIcons().some((icon) => icon.includes("<path") && icon.includes(color)));
      await site.pressNear(place, 0, -40);
      assert.equal(site.park, place.name, "The pin can be pressed too");
    }

    await site.pressKey("Escape");
    await site.settle();
    assert.equal(countPins(), 0);
  });

  test(`${drawing}: words appear when zooming in, and go away`, async (t) => {
    const site = await Site.open(t, { drawing });
    for (const [zoom, hasWords] of [
      [11, false],
      [15, true],
      [11, false],
    ] as const) {
      site.map.moveCamera({ center: CLOSED, zoom });
      await site.settle();
      const icons = isCanvas
        ? site.getCanvasDots().map(({ svg }) => svg)
        : site.markers.map((marker) => decodeURIComponent(JSON.stringify(marker.getIcon())));
      assert.equal(
        icons.some((icon) => icon.includes("Fermée")),
        hasWords,
        `Zoom ${zoom}`
      );
    }
  });
}
