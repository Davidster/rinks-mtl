/**
 * The map's popups and movements, and the visitor's location. Google Maps is fake.
 */

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { distanceKm } from "../../src/public/userLocation.js";
import { CLOSED, OPEN, PLACES, Site } from "./site.js";

test("dots open the popup of their own place, with its links and rinks", async (t) => {
  const site = await Site.open(t);
  for (const place of PLACES) {
    await site.pressNear(place);
    assert.deepEqual(site.popups, [place.name]);
  }

  await site.pressNear(OPEN);
  const [directions, cityPage] = site.getAll(".rink-popup-actions a");
  assert.equal(
    directions?.getAttribute("href"),
    `https://www.google.com/maps/dir/?api=1&destination=${OPEN.lat},${OPEN.lng}`
  );
  assert.match(cityPage?.getAttribute("href") ?? "", /^https:\/\/montreal\.ca\/lieux\//);
  const selected = site.rinks.filter((rink) => rink.classList.contains("selected"));
  assert.equal(site.getAll(".rink-popup li").length, selected.length);
});

for (const isMobile of [false, true]) {
  test(`${isMobile ? "phone" : "computer"}: a rink in the list flies to it`, async (t) => {
    const site = await Site.open(t, { isMobile, isAnimated: true });
    if (isMobile) {
      await site.press("#mobile-list-header");
    }
    const getCard = () => site.rinks[site.rinkNames.indexOf(CLOSED.name)];
    const button = getCard()?.querySelector("button");
    assert.ok(button);

    const { moveCount } = site.map;
    button.click();
    assert.ok(getCard()?.classList.contains("selected"));
    assert.deepEqual(site.popups, [], "Opens at the end of the flight");
    for (let waits = 0; site.popups.length === 0 && waits < 20; waits++) {
      await site.settle();
    }
    assert.deepEqual(site.popups, [CLOSED.name]);
    assert.ok(site.map.moveCount - moveCount > 5, "Takes a few frames");
    assert.equal(site.map.getZoom(), 15);
    assert.ok(site.map.getBounds().contains(CLOSED));
    assert.equal(site.isListOpen, false);
    assert.equal(site.get(".gm-style-iw").dataset.shouldFocus, "true", "For keyboards");

    // Again, when it is already there
    await site.settle(); // On phones, the map still moves to fit the popup
    const before = site.map.camera;
    button.click();
    await site.settle();
    assert.equal(site.map.camera, before);
    assert.deepEqual(site.popups, [CLOSED.name]);

    await site.closePopup();
    assert.ok(!getCard()?.classList.contains("selected"));
  });
}

test("the list and popup stay when the layout changes", async (t) => {
  const site = await Site.open(t, { isMobile: true });
  const names = site.rinkNames;
  await site.pressNear(CLOSED);
  for (const [shown, hidden] of [
    ["#rinks-list", "#mobile-rinks-list"],
    ["#mobile-rinks-list", "#rinks-list"],
  ] as const) {
    await site.changeLayout();
    assert.equal(site.getAll(`${shown} .rink`).length, names.length);
    assert.equal(site.getAll(`${hidden} .rink`).length, 0, "Isn't rendered for nothing");
    assert.deepEqual(site.rinkNames, names);
    const selected = site.getAll(`${shown} .rink.selected .rink-name`);
    assert.ok(selected.some((name) => name.textContent === CLOSED.name));
    assert.deepEqual(site.popups, [CLOSED.name]);
  }
});

const DOWNTOWN = { lat: 45.5017, lng: -73.5673 };

function openFrom(t: TestContext, { lat, lng }: typeof DOWNTOWN, accuracy = 20): Promise<Site> {
  return Site.open(t, { isMobile: true, visitor: { latitude: lat, longitude: lng, accuracy } });
}

test("a visitor in Montreal sees the rinks around them, and can come back", async (t) => {
  const site = await openFrom(t, DOWNTOWN);
  const home = site.map.camera;
  assert.ok(home.zoom >= 12 && home.zoom <= 15);
  const nearest = [...PLACES].sort((a, b) => distanceKm(DOWNTOWN, a) - distanceKm(DOWNTOWN, b));
  assert.ok(nearest[0] && site.map.getBounds().contains(nearest[0]));
  assert.deepEqual(
    site.markers.map((marker) => marker.getPosition()),
    [DOWNTOWN]
  );

  site.map.moveCamera({ center: CLOSED, zoom: 17 });
  await site.press("#locate-button");
  assert.deepEqual(site.map.camera, home);
});

test("a visitor who is elsewhere, or whose location is vague, sees the city", async (t) => {
  for (const [position, accuracy] of [
    [{ lat: 43.65, lng: -79.38 }, 20],
    [DOWNTOWN, 50_000],
  ] as const) {
    const site = await openFrom(t, position, accuracy);
    assert.equal(site.map.getZoom(), 11);
    assert.equal(site.markers.length, 0);
  }
});

test("the location button explains why it can't help", async (t) => {
  for (const [visitor, message] of [
    ["denied", /bloqué/],
    ["unavailable", /Impossible/],
  ] as const) {
    const site = await Site.open(t, { visitor });
    const button = site.get("#locate-button");
    assert.equal(button.hidden, false);
    await site.press(button);
    assert.match(site.get("#map-message").textContent ?? "", message);
    await site.settle(6000);
    assert.equal(site.get("#map-message").textContent, "", "Goes away");
  }
});

test("touching the map stops the flight", async (t) => {
  const site = await Site.open(t, { isAnimated: true });
  site.map.press(CLOSED);
  site.map.getDiv().dispatchEvent(new Event("pointerdown"));
  const before = site.map.camera;
  await site.settle();
  await site.settle();
  assert.equal(site.map.camera, before);
  assert.deepEqual(site.popups, []);
});
