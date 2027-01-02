/**
 * The parks' own addresses, and what the browser's back button does.
 */

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import savedRinks from "../data/rinks.json" with { type: "json" };
import { getParkPath } from "../../src/public/parkLinks.js";
import { groupByLocation } from "../../src/public/rinkFilters.js";
import { getClientTranslations, type Language } from "../../src/public/translations.js";
import type { Place } from "../data/places.js";
import { CLOSED, OPEN, PLACES, RINKS, Site, type FakeServer, type SiteOptions } from "./site.js";

function getPath({ lat, lng }: Place, lang: Language = "fr"): string {
  const key = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  const rinks = groupByLocation(savedRinks[lang]).get(key);
  assert.ok(rinks);
  return getParkPath(rinks, getClientTranslations(lang));
}

const SITE_TITLE = getClientTranslations("fr").siteTitle;

/** Checks everything that says which park is open, or that none is */
function expectPark(site: Site, place: Place | null): void {
  assert.equal(site.park, place?.name ?? null);
  assert.equal(site.path, place ? getPath(place) : "/fr");
  const { title } = site.document;
  assert.ok(place ? title.startsWith(`${place.name} : `) : title === SITE_TITLE, title);
  assert.deepEqual(
    site.getAll(".language-link").map((link) => link.getAttribute("href")),
    place ? [getPath(place), getPath(place, "en")] : ["/fr", "/en"]
  );
}

function openList(site: Site, isMobile: boolean): Promise<void> {
  return isMobile ? site.press("#mobile-list-header") : Promise.resolve();
}

for (const isMobile of [false, true]) {
  const device = isMobile ? "phone" : "computer";
  const open = (t: TestContext, options: SiteOptions = {}): Promise<Site> =>
    Site.open(t, { isMobile, ...options });

  test(`${device}: the address follows the park, and back returns to the list`, async (t) => {
    const site = await open(t);
    expectPark(site, null);
    const { historyLength } = site;
    await openList(site, isMobile);
    const link = site.cards[site.cardNames.indexOf(CLOSED.name)]?.querySelector("a");
    assert.ok(link);
    assert.equal(link.getAttribute("href"), getPath(CLOSED));
    await site.press(link);
    expectPark(site, CLOSED);
    assert.equal(site.historyLength, historyLength + 1);

    await site.pressNear(OPEN);
    expectPark(site, OPEN);
    assert.equal(site.historyLength, historyLength + 1, "Other parks don't add steps");

    await site.goBack();
    expectPark(site, null);
    assert.equal(site.isListOpen, isMobile, "Like when the visitor left it");
    await site.goBack({ isForward: true });
    expectPark(site, OPEN);
    assert.equal(site.isListOpen, false);

    // Closing the park is the same as going back
    await site.press(".all-rinks");
    expectPark(site, null);
    assert.equal(site.isListOpen, isMobile);
    await site.goBack({ isForward: true });
    expectPark(site, OPEN);
    await site.pressKey("Escape");
    expectPark(site, null);
    assert.equal(site.historyLength, historyLength + 1);
  });

  test(`${device}: a park's page opens it right away, and stays there`, async (t) => {
    const visitor = { latitude: OPEN.lat, longitude: OPEN.lng, accuracy: 20 };
    const site = await open(t, { path: getPath(CLOSED), visitor, isLocationAllowed: true });
    expectPark(site, CLOSED);
    assert.equal(site.map.getZoom(), 15);
    assert.equal(site.map.moveCount, 0, "Doesn't show the city first");
    assert.ok(site.map.getBounds().contains(CLOSED));
    assert.match(site.parkText, /\d km/, "Shows how far it is");
    assert.equal(site.markers.length, 1, "Shows the visitor");
    assert.equal(site.cards.length, PLACES.length);

    // Closing it doesn't leave the site
    const { historyLength } = site;
    await site.press(".all-rinks");
    expectPark(site, null);
    assert.equal(site.isListOpen, isMobile);
    assert.equal(site.historyLength, historyLength);
    await site.pressNear(OPEN);
    expectPark(site, OPEN);
    await site.goBack();
    expectPark(site, null);
  });

  test(`${device}: a park's page never asks for the location`, async (t) => {
    const site = await open(t, { path: getPath(CLOSED) });
    assert.equal(site.locationRequestCount, 0);
  });
}

test("the filters are in a park's address, and stay when going back", async (t) => {
  const site = await Site.open(t, { isMobile: true, path: "/fr?search=patinoire" });
  await site.pressNear(OPEN);
  assert.equal(site.query, "?search=patinoire");
  await site.press("#mobile-show-open-only");
  assert.equal(site.path, getPath(OPEN));
  assert.equal(site.query, "?open=true&search=patinoire");
  await site.goBack();
  expectPark(site, null);
  assert.equal(site.query, "?open=true&search=patinoire");
  assert.ok(site.get("#mobile-show-open-only").matches(":checked"));

  // The server's page already has them
  const linked = await Site.open(t, { path: `${getPath(CLOSED)}?open=true` });
  expectPark(linked, CLOSED);
  assert.equal(linked.query, "?open=true");
  assert.ok(linked.getAll(".nearby .rink").every((card) => card.classList.contains("open")));
});

test("links to parks open in a new tab with Ctrl, Command or Shift", async (t) => {
  const site = await Site.open(t);
  for (const key of ["ctrlKey", "metaKey", "shiftKey"]) {
    assert.equal(site.clickWith(".rinks-list .rink-name a", key), false, "Left to the browser");
    assert.equal(site.park, null);
  }
  await site.pressNear(OPEN);
  assert.equal(site.clickWith(".nearby .rink-name a", "ctrlKey"), false);
  assert.equal(site.clickWith(".all-rinks", "ctrlKey"), false);
  assert.equal(site.park, OPEN.name);
});

test("a park's page opens it once the server has the rinks", async (t) => {
  const site = await Site.open(t, { path: getPath(CLOSED), server: { rinks: null } });
  assert.equal(site.park, null);
  assert.equal(site.path, getPath(CLOSED));
  await site.updateServer({ rinks: { en: savedRinks.en, fr: savedRinks.fr } });
  expectPark(site, CLOSED);

  // The server can only redirect an old address once it has the rinks, so the page corrects it
  const oldPath = getPath(CLOSED).replace("/montreal/", "/");
  assert.notEqual(oldPath, getPath(CLOSED));
  const old = await Site.open(t, { path: `${oldPath}?open=true`, server: { rinks: null } });
  assert.equal(old.path, oldPath);
  await old.updateServer({ rinks: { en: savedRinks.en, fr: savedRinks.fr } });
  expectPark(old, CLOSED);
  assert.equal(old.query, "?open=true");
});

test("the page of a park that doesn't exist shows the list", async (t) => {
  const site = await Site.open(t, { path: "/fr/patinoires/parc-nulle-part" });
  expectPark(site, null);
  assert.equal(site.cards.length, PLACES.length);
});

test("the address changes if the city removes the park", async (t) => {
  const site = await Site.open(t, { path: getPath(CLOSED) });
  const rinks = RINKS.filter((rink) => rink.name !== CLOSED.name);
  await site.updateServer({ rinks: { en: rinks, fr: rinks } });
  expectPark(site, null);
});

test("a park's page stays there while the rinks that it downloads are too old to have the park", async (t) => {
  // Google reuses its copy of them for weeks, and left out pages that went to the list
  const without = (...names: readonly string[]): FakeServer["rinks"] => {
    const rinks = RINKS.filter(({ name }) => !names.includes(name));
    return { en: rinks, fr: rinks };
  };
  const site = await Site.open(t, {
    path: getPath(CLOSED),
    server: { rinks: without(CLOSED.name) },
  });
  expectPark(site, CLOSED);
  await site.updateServer({ rinks: without(CLOSED.name, OPEN.name) });
  expectPark(site, CLOSED);
  await site.press("#show-open-only");
  expectPark(site, CLOSED);
  assert.equal(site.query, "?open=true");

  // Once they have it, it is like any other park
  await site.updateServer({ rinks: { en: savedRinks.en, fr: savedRinks.fr } });
  expectPark(site, CLOSED);
  await site.updateServer({ rinks: without(CLOSED.name) });
  expectPark(site, null);

  // Closing it goes to the list
  const closed = await Site.open(t, {
    path: getPath(CLOSED),
    server: { rinks: without(CLOSED.name) },
  });
  await closed.press(".all-rinks");
  expectPark(closed, null);
});

test("a park's page works without Google Maps", async (t) => {
  const site = await Site.open(t, { path: getPath(CLOSED), drawing: null });
  expectPark(site, CLOSED);
  await site.press(".all-rinks");
  expectPark(site, null);
});
