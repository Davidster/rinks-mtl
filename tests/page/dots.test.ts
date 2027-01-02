/**
 * The map's dots, with every way of drawing them. Google Maps is fake.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { COLORS_KEY } from "../../src/public/colorScheme.js";
import type { Camera } from "./fakeMaps.js";
import { ALL_PLACES, CLOSED, OPEN, PLACES, RINKS, Site } from "./site.js";

const OPEN_PLACES = PLACES.filter((place) => place.isOpen);

/** In the closed park's label, whose name can be on several lines */
const CLOSED_WORD = CLOSED.name.split(/[ -]/).at(-1) ?? "";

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

test("on a dark page, the map and its dots are dark too", async (t) => {
  for (const isDark of [false, true]) {
    const site = await Site.open(t, { isDark });
    site.map.moveCamera(CITY);
    await site.settle();
    assert.equal(site.map.options.colorScheme, isDark ? "DARK" : undefined);
    assertDotsMatch(site, PLACES, CITY);
    const count = (color: string): number =>
      site.getCanvasDots().filter(({ svg }) => svg.includes(color)).length;
    assert.equal(count("#35cc74"), isDark ? OPEN_PLACES.length : 0);
    assert.equal(count("#12813c"), isDark ? 0 : OPEN_PLACES.length);
    const shadow = `fill="${isDark ? "#060c10" : "#22303a"}"`;
    assert.equal(count(shadow), PLACES.length, "Every dot has the shadow for this map");

    site.map.moveCamera({ center: CLOSED, zoom: 15 });
    await site.settle();
    const label = site.getCanvasDots().find(({ svg }) => svg.includes(`${CLOSED_WORD}</text>`));
    const colors = [...(label?.svg ?? "").matchAll(/<text [^>]*fill="([^"]*)"/g)].map(([, c]) => c);
    assert.ok(colors.length >= 2, "Its name and status");
    assert.deepEqual([...new Set(colors)], [isDark ? "#8a9ba8" : "#59626a"], "All in grey");

    site.map.moveCamera(CITY);
    await site.settle();
    await site.pressNear(OPEN);
    await site.settle();
    const pin = site.getCanvasDots().find(({ svg }) => svg.includes("<path"))?.svg ?? "";
    assert.ok(pin.includes(isDark ? 'fill="#35cc74"' : 'fill="#12813c"'), "Its dot");
    assert.equal(pin.includes('fill="#37505f"'), isDark, "The pin isn't white on the dark map");
    const name = isDark ? 'fill="#5bd68c" stroke="#1b272f"' : 'fill="#0b5226" stroke="#fff"';
    assert.ok(pin.includes(name), "Its name is a shade of green that can be read on the map");
  }
});

test("on the light map, there is a gap between dots that touch, and only there", async (t) => {
  for (const isDark of [false, true]) {
    const site = await Site.open(t, { hasAllRinks: true, isDark });
    site.map.moveCamera({ ...CITY, zoom: 9 });
    await site.settle();
    const { cutCount } = site;
    assert.equal(cutCount > 0, !isDark, `${cutCount} cuts`);
    assert.ok(cutCount < ALL_PLACES.length, "Not for dots that are alone");

    site.map.moveCamera({ center: OPEN, zoom: 17 });
    await site.settle();
    assert.ok(site.getCanvasDots().length > 0);
    assert.equal(site.cutCount, 0, "No dots touch up close");
  }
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

test("the page only follows the device to dark mode while someone sees it", async (t) => {
  const site = await Site.open(t);
  const isDark = (): boolean => site.document.documentElement.classList.contains("dark");

  // iPhones switch back and forth when they take pictures of a page that goes to the background
  site.changeColorScheme();
  site.changeColorScheme();
  await site.settle(1000);
  assert.equal(site.mapCount, 1);

  await site.setVisible(false);
  site.changeColorScheme();
  await site.settle(1000);
  assert.equal(site.mapCount, 1, "Maps that nobody sees would be a waste");
  await site.setVisible(true);
  await site.settle(1000);
  assert.ok(isDark());
  assert.equal(site.mapCount, 2);

  await site.setVisible(false);
  await site.setVisible(true);
  await site.settle(1000);
  assert.equal(site.mapCount, 2, "Only when it changed");
});

for (const isStorageBlocked of [false, true]) {
  test(`visitors can choose light or dark${isStorageBlocked ? ", even if the browser blocks storage" : ""}`, async (t) => {
    const site = await Site.open(t);
    const { defaultView } = site.document;
    assert.ok(defaultView);
    if (isStorageBlocked) {
      for (const method of ["getItem", "setItem", "removeItem"] as const) {
        t.mock.method(defaultView.Storage.prototype, method, () => {
          throw new Error("Blocked");
        });
      }
    }
    const isDark = (): boolean => site.document.documentElement.classList.contains("dark");
    const getOption = (value: string): HTMLElement =>
      site.get(`input[name="colors"][value="${value}"]`);
    const switchDevice = async (): Promise<void> => {
      site.changeColorScheme();
      await site.settle(1000);
    };
    assert.ok(getOption("auto").matches(":checked"));

    await site.press(getOption("dark"));
    assert.ok(isDark());
    assert.equal(site.mapCount, 2);
    assert.equal(site.map.options.colorScheme, "DARK");

    await switchDevice(); // To dark
    await switchDevice();
    assert.ok(isDark(), "The device doesn't change what the visitor chose");
    assert.ok(getOption("dark").matches(":checked"));
    assert.equal(site.mapCount, 2);

    await site.press(getOption("light"));
    await switchDevice(); // To dark
    assert.ok(!isDark());
    assert.equal(site.mapCount, 3);

    await site.press(getOption("auto"));
    assert.ok(isDark(), "Like the device again");
    await switchDevice();
    assert.ok(!isDark());
    assert.equal(site.mapCount, 5);
  });
}

test("the choice of light or dark is remembered, and the same in other tabs", async (t) => {
  const site = await Site.open(t);
  const storage = site.document.defaultView?.localStorage;
  await site.press('input[name="colors"][value="dark"]');
  assert.equal(storage?.getItem(COLORS_KEY), "dark");

  await site.setVisible(false);
  storage?.setItem(COLORS_KEY, "light"); // In another tab
  await site.setVisible(true);
  await site.settle(1000);
  assert.ok(!site.document.documentElement.classList.contains("dark"));
  assert.ok(site.get('input[name="colors"][value="light"]').matches(":checked"));

  await site.press('input[name="colors"][value="auto"]');
  assert.equal(storage?.getItem(COLORS_KEY), null);
});

test("the page follows the device to dark mode without Google Maps too", async (t) => {
  const site = await Site.open(t, { drawing: null });
  site.changeColorScheme();
  await site.settle(1000);
  assert.ok(site.document.documentElement.classList.contains("dark"));
});

for (const drawing of ["canvas", "raster", "no-canvas"] as const) {
  const isCanvas = drawing === "canvas";

  test(`${drawing}: a new map replaces the old one when the device switches to dark mode`, async (t) => {
    const site = await Site.open(t, {
      drawing,
      visitor: { latitude: OPEN.lat, longitude: OPEN.lng, accuracy: 10 },
      isLocationAllowed: true,
    });
    await site.press(site.id("show-open-only"));
    await site.pressNear(OPEN);
    site.map.moveCamera({ ...CITY, zoom: 9.7 });
    await site.settle();
    const { camera } = site.map;
    const { path, query } = site;
    const markerCount = site.markers.length;

    site.changeColorScheme();
    await site.settle(1000);
    await site.settle(); // For the fallback's markers
    assert.equal(site.mapCount, 2);
    assert.equal(site.map.options.colorScheme, "DARK");
    assert.deepEqual(site.map.camera, camera, "It shows the same place");
    assert.equal(site.getAll("#map").length, 1);
    assert.equal(site.getAll("#map .dot-canvas").length, isCanvas ? 1 : 0);
    assert.equal(site.park, OPEN.name);
    assert.deepEqual([site.path, site.query], [path, query]);
    assert.equal(site.markers.length, markerCount, "None of the old ones are left");
    assert.ok(site.markers.every((marker) => marker.getMap() === site.map));
    if (isCanvas) {
      assertDotsMatch(site, OPEN_PLACES, site.map.camera);
      assert.ok(site.getCanvasDots().some(({ svg }) => svg.includes("#35cc74")));
    }

    await site.pressKey("Escape");
    await site.press(site.id("show-open-only"));
    await site.pressNear(CLOSED);
    assert.equal(site.park, CLOSED.name, "The new dots can be pressed");

    site.changeColorScheme();
    await site.settle(1000);
    assert.equal(site.mapCount, 3);
    assert.equal(site.map.options.colorScheme, undefined);
    assert.equal(site.park, CLOSED.name);
  });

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

      // Its label, on the side that has room
      for (const [right, below] of [
        [35, 0],
        [-35, 0],
      ] as const) {
        await site.pressKey("Escape");
        await site.pressNear(OPEN, right, below);
        if (site.park !== null) {
          break;
        }
      }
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

  test(`${drawing}: closed parks' labels appear when zooming in, and go away`, async (t) => {
    const site = await Site.open(t, { drawing });
    for (const [zoom, hasLabels] of [
      [13, false],
      [14, true],
      [15, true],
      [11, false],
    ] as const) {
      site.map.moveCamera({ center: CLOSED, zoom });
      await site.settle();
      const icons = isCanvas
        ? site.getCanvasDots().map(({ svg }) => svg)
        : site.markers.map((marker) => decodeURIComponent(JSON.stringify(marker.getIcon())));
      // The fallback's markers also draw what is out of sight, and the closed park is always in the middle
      const label = icons.find((icon) => icon.includes("Fermée"));
      assert.equal(label !== undefined, hasLabels, `Zoom ${zoom}`);
      const hasName = icons.some((icon) => icon.includes("Fermée") && icon.includes(CLOSED_WORD));
      assert.equal(hasName, hasLabels, `Its name at zoom ${zoom}`);
    }
  });
}
