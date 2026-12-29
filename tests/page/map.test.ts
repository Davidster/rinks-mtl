/**
 * The parks' details, the map's movements, and the visitor's location. Google Maps is fake.
 */

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { distanceKm } from "../../src/public/mapGeometry.js";
import { ALL_PLACES, CLOSED, OPEN, PLACES, RINKS, Site } from "./site.js";

test("dots open the details of their own park, with its links and rinks", async (t) => {
  const site = await Site.open(t);
  for (const place of PLACES) {
    await site.pressNear(place);
    assert.equal(site.park, place.name);
  }

  await site.pressNear(OPEN);
  const [directions, cityPage] = site.getAll(".park-links a");
  assert.equal(
    decodeURIComponent(directions?.getAttribute("href") ?? ""),
    `https://www.google.com/maps/dir/?api=1&destination=${OPEN.lat},${OPEN.lng}`
  );
  assert.match(cityPage?.getAttribute("href") ?? "", /^https:\/\/montreal\.ca\/lieux\//);
  const rinksThere = RINKS.filter(({ lat, lng }) => lat === OPEN.lat && lng === OPEN.lng);
  assert.equal(site.getAll(".park-rinks li").length, rinksThere.length);
  assert.match(site.parkText, /Statut mis à jour par la Ville \S/);
});

test("computer: a park that opens catches the eye", async (t) => {
  const site = await Site.open(t);
  const countSkaters = () => site.getAll(".park-picture ellipse").length;
  const getPins = () =>
    site.getCanvasDots().filter(({ svg }) => svg.includes("<path") && svg.includes("</tspan>"));
  await site.pressNear(CLOSED);
  const skatersWhileClosed = countSkaters();
  assert.equal(site.getAll(".closed-sign").length, 1);
  const [pin] = getPins();
  const words = [...(pin?.svg.matchAll(/<tspan[^>]*>([^<]*)</g) ?? [])].map(([, line]) => line);
  assert.equal(words.join("").replaceAll(" ", ""), CLOSED.name.replaceAll(" ", ""));
  assert.equal(getPins().length, 1);

  const content = site.get("#details-content").classList;
  assert.ok(content.contains("appearing"));
  await site.pressNear(OPEN);
  assert.ok(countSkaters() > skatersWhileClosed, "Only has skaters if it is open");
  assert.equal(site.getAll(".closed-sign").length, 0);
  assert.ok(content.contains("appearing"));

  // Not again when something changes
  await site.press("#show-open-only");
  assert.ok(!content.contains("appearing"));
});

test("the details list the closest parks, which open too", async (t) => {
  const site = await Site.open(t, { isMobile: true });
  await site.pressNear(OPEN);
  const [closest] = PLACES.filter((place) => place !== OPEN).sort(
    (a, b) => distanceKm(OPEN, a) - distanceKm(OPEN, b)
  );
  assert.ok(closest);
  const cards = site.getAll(".nearby .rink");
  assert.equal(cards.length, 5);
  assert.match(cards[0]?.textContent ?? "", /\d\skm d'ici/);

  await site.press("#details-grip");
  assert.ok(site.isParkFull);
  await site.press(site.get(".nearby .rink-name a"));
  assert.equal(site.park, closest.name);
  assert.ok(!site.isParkFull, "Shows the map again");
  assert.ok(site.map.getBounds().contains(closest));
  assert.ok(site.document.activeElement?.matches(".park-name"), "Keeps the keyboard's place");
});

for (const isMobile of [false, true]) {
  test(`${isMobile ? "phone" : "computer"}: the parks nearby match the filters, but not the search`, async (t) => {
    const path = `/fr?open=true&search=${encodeURIComponent(OPEN.name)}`;
    const site = await Site.open(t, { isMobile, path });
    await site.pressNear(OPEN);
    const getNames = () =>
      site.getAll(".nearby .rink-name").map((name) => name.textContent?.trim() ?? "");
    const others = PLACES.filter((place) => place !== OPEN).sort(
      (a, b) => distanceKm(OPEN, a) - distanceKm(OPEN, b)
    );
    const open = others.filter((place) => place.isOpen).slice(0, 5);
    assert.ok(open.length > 0);
    assert.deepEqual(
      getNames(),
      open.map((place) => place.name)
    );

    // Shows the rest without leaving the park
    const button = site.get(".nearby .show-hidden-rinks");
    assert.match(button.textContent ?? "", /^Afficher \d+ patinoires? masquées?$/);
    button.focus();
    await site.press(button);
    assert.equal(site.park, OPEN.name);
    assert.deepEqual(
      getNames(),
      others.slice(0, 5).map((place) => place.name)
    );
    assert.equal(site.getAll(".show-hidden-rinks").length, 0);
    assert.ok(site.document.activeElement?.closest(".nearby .rink"), "Keeps the keyboard's place");
    assert.doesNotMatch(site.query, /open/);
    assert.match(site.query, /search/);
    assert.ok(!site.get(site.id("show-open-only")).matches(":checked"));
  });

  test(`${isMobile ? "phone" : "computer"}: a rink in the list opens its park and flies to it`, async (t) => {
    const site = await Site.open(t, { isMobile, isAnimated: true });
    if (isMobile) {
      await site.press("#mobile-list-header");
    }
    const getLink = () => site.cards[site.cardNames.indexOf(CLOSED.name)]?.querySelector("a");

    const { moveCount } = site.map;
    getLink()?.click();
    assert.equal(site.park, CLOSED.name, "Right away");
    assert.ok(site.document.activeElement?.matches(".park-name"), "For keyboards");
    assert.equal(site.isListOpen, false);
    for (let waits = 0; waits < 20; waits++) {
      await site.settle();
    }
    assert.ok(site.map.moveCount - moveCount > 5, "Takes a few frames");
    assert.equal(site.map.getZoom(), 15);
    const { x, y } = site.map.getPoint(CLOSED);
    assert.ok(Math.abs(x) < 1);
    if (isMobile) {
      const top = 700 / 2 + y;
      assert.ok(top - 45 > 110 && top < 154 + 0.29 * 600, "Between the chips and the details");
    } else {
      assert.ok(Math.abs(y) < 1);
    }

    // Again, when it is already there
    const before = site.map.camera;
    site.map.press(CLOSED);
    await site.settle();
    assert.equal(site.map.camera, before);
    assert.equal(site.park, CLOSED.name);

    // Back to the list
    await site.press(".all-rinks");
    assert.equal(site.park, null);
    assert.equal(site.isListOpen, isMobile);
    assert.equal(site.document.activeElement, getLink(), "Keeps the keyboard's place");
  });
}

test("phone: the details open halfway, and can be pulled up or down", async (t) => {
  const site = await Site.open(t, { isMobile: true });
  const [slow, fast] = [0.2, 2];
  const countPins = (): number =>
    site.getCanvasDots().filter(({ svg }) => svg.includes("<path")).length;
  const expectPark = (stop: "full" | "half" | "low" | null): void => {
    assert.equal(site.park, stop && CLOSED.name);
    assert.equal(site.isParkFull, stop === "full");
    assert.equal(site.isParkLow, stop === "low");
    assert.equal(site.get("#mobile-list").inert, stop !== null);
    assert.equal(countPins(), stop ? 1 : 0);
  };
  const sheet = "#details-content";
  await site.pressNear(CLOSED);
  expectPark("half");
  await site.drag(sheet, -30, slow);
  expectPark("half");
  await site.drag(sheet, -100, slow);
  expectPark("full");
  await site.drag(sheet, 100, slow);
  expectPark("half");
  await site.drag(sheet, -40, fast);
  expectPark("full");
  await site.drag(sheet, 40, fast);
  expectPark("half");

  // Pulling it down shows the map, but keeps the park selected
  const { camera } = site.map;
  await site.drag(sheet, 40, fast);
  expectPark("low");
  await site.drag(sheet, 40, fast);
  expectPark("low");
  assert.equal(site.map.camera, camera);
  await site.press(".park-name");
  expectPark("half");
  await site.press("#details-grip");
  expectPark("full");
  site.get(sheet).scrollTop = 50;
  await site.drag("#details-grip", 500, slow);
  expectPark("low");
  assert.equal(site.get(sheet).scrollTop, 0, "Shows the park's name");
  await site.press("#details-grip");
  expectPark("half");
  await site.drag(sheet, 300, slow);
  await site.drag(sheet, -40, fast);
  expectPark("half");
  await site.drag(sheet, 300, slow);
  site.map.press(CLOSED);
  await site.settle();
  expectPark("half");

  // Pressing the map elsewhere deselects it
  await site.drag(sheet, 300, slow);
  expectPark("low");
  site.map.press(CLOSED, 0, 100);
  await site.settle();
  expectPark(null);

  // Searching shows the list
  await site.pressNear(CLOSED);
  await site.drag(sheet, 300, slow);
  await site.press("#mobile-search-open");
  expectPark(null);
  assert.ok(site.isListOpen);
});

test("phone: the search takes the logo's place while there is one", async (t) => {
  const site = await Site.open(t, { isMobile: true });
  const input = site.get("#mobile-search-input");
  const isSearching = (): boolean => site.get("#app-header").classList.contains("searching");
  assert.ok(!isSearching());

  await site.press("#mobile-search-open");
  assert.ok(isSearching());
  assert.ok(site.isListOpen);
  assert.equal(site.document.activeElement, input, "Ready to type");
  input.blur();
  assert.ok(!isSearching(), "Nothing was typed");

  await site.press("#mobile-search-open");
  await site.search("jarry");
  assert.equal(site.query, "?search=jarry");
  input.blur();
  assert.ok(isSearching(), "Shows what the list is filtered by");
  // Pressing a button doesn't take the focus away on iPhones, nor here
  input.focus();
  await site.press("#mobile-search-clear");
  assert.ok(!isSearching());
  assert.equal(site.query, "");

  await site.press("#mobile-search-open");
  await site.press("#mobile-search-clear");
  assert.ok(!isSearching(), "Also closes an empty search");

  const shared = await Site.open(t, { isMobile: true, path: "/fr?search=jarry" });
  assert.ok(shared.get("#app-header").classList.contains("searching"));
});

test("phone: changing the filters keeps the park open, even if they hide it", async (t) => {
  const site = await Site.open(t, { isMobile: true, path: "/fr?search=parc" });
  await site.pressNear(CLOSED);
  await site.press("#details-grip");
  const { camera } = site.map;
  const getNearby = () => site.getAll(".nearby .rink").length;
  const nearbyCount = getNearby();
  const chips = "#mobile-chips";
  for (const change of [
    () => site.press("#mobile-show-open-only"),
    () => site.press(`${chips} .maintenance-menu input[value="yesterday"]`),
    () => site.press(`${chips} .maintenance-menu .chip-clear`),
    () => site.press("#mobile-show-multiple-rinks"),
    () => site.press("#mobile-show-multiple-rinks"),
    () => site.press("#mobile-search-clear"),
  ]) {
    await change();
    assert.equal(site.park, CLOSED.name);
    assert.ok(site.isParkFull, "The sheet stays where it is");
    assert.equal(site.map.camera, camera);
    const pins = site.getCanvasDots().filter(({ svg }) => svg.includes("<path"));
    assert.equal(pins.length, 1);
  }
  assert.equal(site.query, "?open=true");
  assert.ok(getNearby() < nearbyCount, "Only shows the open ones");
  await site.press("#mobile-show-open-only");
  assert.equal(getNearby(), nearbyCount);
});

test("phone: pressing the map to close a filter's menu keeps the park open", async (t) => {
  const site = await Site.open(t, { isMobile: true });
  await site.pressNear(CLOSED);
  const menu = "#mobile-chips .type-filter-details";
  const pressMap = async (): Promise<void> => {
    site.map.getDiv().dispatchEvent(new Event("pointerdown"));
    site.map.press(CLOSED, 0, 100);
    await site.press(site.map.getDiv());
  };
  await site.press(`${menu} summary`);
  assert.ok(site.get(menu).hasAttribute("open"));
  await pressMap();
  assert.ok(!site.get(menu).hasAttribute("open"));
  assert.equal(site.park, CLOSED.name);
  await pressMap();
  assert.equal(site.park, null);
});

test("computer: the list is where it was after closing the details", async (t) => {
  const site = await Site.open(t);
  const list = site.get(".sidebar > .rinks-list-container");
  list.scrollTop = 300;
  await site.pressNear(CLOSED);
  list.scrollTop = 0; // Browsers do this, because it is hidden
  await site.pressNear(OPEN);
  await site.press(".all-rinks");
  assert.equal(list.scrollTop, 300);
});

test("the details work without Google Maps", async (t) => {
  const site = await Site.open(t, { drawing: null, isMobile: true });
  await site.press("#mobile-list-header");
  await site.press(".rinks-list .rink-name a");
  assert.ok(site.park);
  assert.equal(site.isListOpen, false);
});

test("the list and details stay when the layout changes", async (t) => {
  const site = await Site.open(t, { isMobile: true });
  const names = site.cardNames;
  await site.pressNear(CLOSED);
  for (const [shown, hidden] of [
    ["#rinks-list", "#mobile-rinks-list"],
    ["#mobile-rinks-list", "#rinks-list"],
  ] as const) {
    await site.changeLayout();
    assert.equal(site.getAll(`${shown} .rink`).length, names.length);
    assert.equal(site.getAll(`${hidden} .rink`).length, 0, "Isn't rendered for nothing");
    assert.deepEqual(site.cardNames, names);
    assert.equal(site.park, CLOSED.name);
  }
});

const DOWNTOWN = { lat: 45.5017, lng: -73.5673 };

/** Opens the site as a visitor who already allowed it to locate them, unless the options differ */
function openFrom(
  t: TestContext,
  { lat, lng }: typeof DOWNTOWN,
  { accuracy = 20, isLocationAllowed = true }: LocationOptions = {}
): Promise<Site> {
  const visitor = { latitude: lat, longitude: lng, accuracy };
  return Site.open(t, { isMobile: true, visitor, isLocationAllowed });
}

interface LocationOptions {
  readonly accuracy?: number;
  readonly isLocationAllowed?: boolean | null;
}

for (const isMobile of [false, true]) {
  test(`${isMobile ? "phone" : "computer"}: at first, the map is centered on the rinks`, async (t) => {
    const site = await Site.open(t, { isMobile, hasAllRinks: true });
    const { clientWidth: width, clientHeight: height } = site.map.getDiv();
    const top = site.get("#mobile-chips").getBoundingClientRect().bottom;
    const points = ALL_PLACES.map((place) => site.map.getPoint(place)).map(({ x, y }) => ({
      x: x + width / 2,
      y: y + height / 2,
    }));
    const visible = points.filter(({ x, y }) => x > 0 && x < width && y > top && y < height);
    // A phone is too narrow for the West Island and downtown at once
    assert.ok(visible.length >= points.length * (isMobile ? 0.9 : 1), `Shows ${visible.length}`);
  });
}

test("the site only asks for the location once its button is pressed", async (t) => {
  for (const isLocationAllowed of [false, null]) {
    const site = await openFrom(t, DOWNTOWN, { isLocationAllowed });
    assert.equal(site.locationRequestCount, 0);
    assert.equal(site.map.getZoom(), 11, "Shows the city");
    assert.equal(site.markers.length, 0);

    await site.press("#locate-button");
    assert.equal(site.locationRequestCount, 1);
    assert.equal(site.markers.length, 1);
    assert.ok(site.map.getZoom() >= 12, "Shows the rinks around the visitor");
  }
});

test("a visitor who allowed their location sees the rinks around them, and can come back", async (t) => {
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
    const site = await openFrom(t, position, { accuracy });
    assert.ok(site.locationRequestCount > 0);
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

/** Gets the distances in the list, in kilometers */
function getDistances(site: Site): readonly number[] {
  return site.cards.map((card) =>
    parseFloat(card.querySelector(".rink-distance")?.textContent?.replace(",", ".") ?? "")
  );
}

function isSorted(numbers: readonly number[]): boolean {
  return numbers.every((number, index) => number >= (numbers[index - 1] ?? 0));
}

for (const isMobile of [false, true]) {
  const device = isMobile ? "phone" : "computer";

  test(`${device}: "near me" finds the visitor and sorts the list by distance`, async (t) => {
    const visitor = { latitude: DOWNTOWN.lat, longitude: DOWNTOWN.lng, accuracy: 20 };
    const site = await Site.open(t, { isMobile, visitor });
    const names = site.cardNames;
    assert.equal(site.locationRequestCount, 0);
    assert.ok(getDistances(site).every(Number.isNaN));

    await site.press(site.id("near-me"));
    assert.equal(site.locationRequestCount, 1);
    assert.equal(site.markers.length, 1, "Shows the visitor");
    assert.ok(site.map.getZoom() >= 12, "Shows the rinks around them");
    assert.ok(isSorted(getDistances(site)));
    const nearest = [...PLACES].sort((a, b) => distanceKm(DOWNTOWN, a) - distanceKm(DOWNTOWN, b));
    assert.equal(site.cardNames[0], nearest[0]?.name);
    assert.equal(site.query, "", "A link that is shared must not ask for the location");
    assert.equal(site.isListOpen, false);
    assert.equal(site.isListHalf, isMobile);
    const { x, y } = site.map.getPoint(DOWNTOWN);
    if (isMobile) {
      assert.ok(Math.abs(x) < 1);
      const top = 700 / 2 + y;
      const middle = (110 + 154 + 0.29 * 600) / 2;
      assert.ok(Math.abs(top - middle) < 1, "In the middle of what the chips and list leave");
    } else {
      assert.ok(Math.abs(y) < 1);
    }

    // Other filters and layouts keep the order
    await site.press(site.id("show-open-only"));
    assert.ok(site.cards.length > 1 && isSorted(getDistances(site)));
    await site.press(site.id("show-open-only"));
    await site.changeLayout();
    assert.ok(isSorted(getDistances(site)));
    assert.ok(site.get(site.id("near-me")).matches(":checked"));

    await site.press(site.id("near-me"));
    assert.deepEqual(site.cardNames, names);
    assert.ok(
      getDistances(site).every((distance) => distance > 0),
      "The distances stay"
    );
  });

  test(`${device}: "near me" turns off if there is no location, and says why`, async (t) => {
    const site = await Site.open(t, { isMobile, visitor: "denied" });
    const names = site.cardNames;
    if (isMobile) {
      await site.press("#mobile-list-header");
    }
    await site.press(site.id("near-me"));
    assert.ok(!site.get(site.id("near-me")).matches(":checked"));
    assert.equal(site.getAll(".locating").length, 0);
    assert.match(site.get("#map-message").textContent ?? "", /bloqué/);
    assert.equal(site.get("#map-message").closest("[inert], #map-container"), null);
    assert.deepEqual(site.cardNames, names);
    assert.equal(site.isListHalf, false);
  });
}

test("phone: turning on a filter shows the list halfway, with a map that still works", async (t) => {
  const site = await Site.open(t, { isMobile: true });
  const expectList = (stop: "full" | "half" | "closed"): void => {
    assert.equal(site.isListOpen, stop === "full");
    assert.equal(site.isListHalf, stop === "half");
    assert.equal(Boolean(site.get("#map-container").inert), stop === "full");
    assert.equal(
      site.get("#mobile-list-scroller").matches("[inert]") &&
        site.get("#mobile-list-scroller").inert !== false,
      stop === "closed"
    );
  };
  const [chip, sheet, header] = [
    "#mobile-show-open-only",
    "#mobile-list-sheet",
    "#mobile-list-header",
  ];
  expectList("closed");
  await site.press(chip);
  expectList("half");

  // It can be pulled up or down
  await site.drag(sheet, -100, 0.2);
  expectList("full");
  await site.drag(sheet, 40, 2);
  expectList("half");
  await site.drag(sheet, 40, 2);
  expectList("closed");
  await site.press(chip);
  expectList("closed"); // Nothing is filtered anymore
  await site.press('#mobile-chips .maintenance-menu input[value="yesterday"]');
  expectList("half");
  await site.press(header);
  expectList("full");
  await site.press(chip);
  expectList("full");
  await site.press(header);
  expectList("closed");
  await site.press("#mobile-chips .maintenance-menu .chip-clear");
  expectList("half"); // Only shows the open ones

  // A park goes back to it
  await site.press(".rinks-list .rink-name a");
  assert.ok(site.park);
  expectList("closed");
  await site.press("#mobile-show-multiple-rinks");
  assert.ok(site.park, "Keeps the park open");
  expectList("closed");
  await site.press(".all-rinks");
  expectList("half");
  site.map.press(CLOSED, 100, 100);
  await site.settle();
  expectList("closed");
});

const ROUGH = { latitude: DOWNTOWN.lat, longitude: DOWNTOWN.lng, accuracy: 800 };
const PRECISE = { latitude: 45.507, longitude: -73.575, accuracy: 20 };

/** Checks where the visitor is shown on the map */
function expectVisitorAt(site: Site, { latitude: lat, longitude: lng }: typeof ROUGH): void {
  assert.deepEqual(
    site.markers.map((marker) => marker.getPosition()),
    [{ lat, lng }]
  );
}

test("a rough location shows right away, then moves once there is a precise one", async (t) => {
  for (const isLocationAllowed of [false, true]) {
    const options = { visitor: ROUGH, preciseVisitor: PRECISE, isLocationAllowed };
    const site = await Site.open(t, options);
    await site.press("#near-me");
    expectVisitorAt(site, ROUGH);
    assert.ok(isSorted(getDistances(site)));
    assert.equal(site.getAll(".locating").length, 0);
    const { camera } = site.map;
    const distances = getDistances(site);

    await site.settle(10_000);
    expectVisitorAt(site, PRECISE);
    assert.ok(isSorted(getDistances(site)));
    assert.notDeepEqual(getDistances(site), distances);
    assert.notDeepEqual(site.map.camera, camera, "Follows the visitor");

    // The rough one doesn't replace it when they ask again
    await site.press("#locate-button");
    expectVisitorAt(site, PRECISE);
  }
});

test("a precise location doesn't move a map that is in use", async (t) => {
  const site = await Site.open(t, { visitor: ROUGH, preciseVisitor: PRECISE });
  await site.press("#near-me");
  site.map.getDiv().dispatchEvent(new Event("pointerdown"));
  const { camera } = site.map;
  await site.settle(10_000);
  expectVisitorAt(site, PRECISE);
  assert.deepEqual(site.map.camera, camera);
});

test("near me waits for a precise location if there is no rough one, and does without", async (t) => {
  const late = await Site.open(t, { visitor: "unavailable", preciseVisitor: PRECISE });
  await late.press("#near-me");
  assert.equal(late.markers.length, 0);
  await late.settle(10_000);
  expectVisitorAt(late, PRECISE);

  const rough = await Site.open(t, { visitor: ROUGH, preciseVisitor: "unavailable" });
  await rough.press("#near-me");
  await rough.settle(10_000);
  expectVisitorAt(rough, ROUGH);
  assert.equal(rough.get("#map-message").textContent, "");
});

test("the list shows distances as soon as the location is known", async (t) => {
  const allowed = await openFrom(t, DOWNTOWN);
  assert.ok(getDistances(allowed).every((distance) => distance > 0));
  assert.ok(!isSorted(getDistances(allowed)), "Open rinks still come first");

  const asked = await openFrom(t, DOWNTOWN, { isLocationAllowed: false });
  await asked.press("#locate-button");
  assert.ok(getDistances(asked).every((distance) => distance > 0));
});

test("the details show the distance once the location is known", async (t) => {
  const visitor = { latitude: DOWNTOWN.lat, longitude: DOWNTOWN.lng, accuracy: 20 };
  const site = await Site.open(t, { visitor });
  await site.pressNear(CLOSED);
  assert.doesNotMatch(site.get(".park-address").textContent ?? "", /km/);
  await site.press("#locate-button");
  assert.match(site.get(".park-address").textContent ?? "", / · \d+(,\d)?\skm$/);

  const phone = await Site.open(t, { visitor, isMobile: true });
  await phone.pressNear(CLOSED);
  await phone.press("#mobile-near-me");
  assert.equal(phone.park, null, "The details would cover the rinks nearby");
});

test("near me works without Google Maps, and only exists if there can be a location", async (t) => {
  const visitor = { latitude: DOWNTOWN.lat, longitude: DOWNTOWN.lng, accuracy: 20 };
  const site = await Site.open(t, { drawing: null, visitor });
  await site.press("#near-me");
  assert.ok(isSorted(getDistances(site)));
  assert.equal(site.get(".near-me-chip").hidden, false);

  const insecure = await Site.open(t, { isSecure: false });
  assert.ok(insecure.getAll(".near-me-chip").every((chip) => chip.hidden));
});

test("touching the map stops the flight", async (t) => {
  const site = await Site.open(t, { isAnimated: true });
  site.map.press(CLOSED);
  site.map.getDiv().dispatchEvent(new Event("pointerdown"));
  const before = site.map.camera;
  await site.settle();
  await site.settle();
  assert.equal(site.map.camera, before);
  assert.equal(site.park, CLOSED.name);
});
