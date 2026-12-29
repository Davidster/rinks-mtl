/**
 * New rinks that arrive while the page is open, and what the page says when they are old or missing.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { shiftByPixels } from "../../src/public/mapGeometry.js";
import type { Rink } from "../../src/public/rinkFilters.js";
import { CLOSED, countPlaces, getType, OPEN_COUNT, PLACES, RINKS, Site } from "./site.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

const OUTDATED = "Ces conditions pourraient ne plus être à jour.";
const CANT_LOAD = "Impossible de charger les patinoires pour le moment.";
const CANT_REACH = "Nous n'arrivons pas à joindre le site de la Ville.";
const WILL_APPEAR = "Elles s'afficheront ici dès que possible.";

/** Makes rinks for the server, the same in both languages */
function toServer(rinks: readonly Rink[]) {
  return { rinks: { en: rinks, fr: rinks } };
}

const [CLOSED_RINK] = RINKS.filter((rink) => rink.name === CLOSED.name);
assert.ok(CLOSED_RINK);

/** Opens every rink at the closed place that the tests use */
const REOPENED = RINKS.map((rink) =>
  rink.name === CLOSED.name ? { ...rink, isOpen: true, iceStatus: "Ouvert" } : rink
);

for (const isMobile of [false, true]) {
  test(`${isMobile ? "phone" : "computer"}: shows changes without losing the visitor's place`, async (t) => {
    const site = await Site.open(t, { isMobile });
    await site.pressNear(CLOSED);
    assert.match(site.parkText, /Fermée/);
    const camera = site.map.camera;
    const { downloadCount } = site;
    const card = site.cards[site.cardNames.indexOf(CLOSED.name)];
    card?.querySelector("a")?.focus();
    const scroller = site.get(
      isMobile ? "#mobile-list-scroller" : ".sidebar .rinks-list-container"
    );
    scroller.scrollTop = 120;

    await site.updateServer({ ageMs: 0 });
    assert.equal(site.downloadCount, downloadCount, "Nothing changed, so nothing to download");

    await site.updateServer(toServer(REOPENED));
    assert.equal(site.downloadCount, downloadCount + 1);
    assert.match(site.parkText, /Ouverte/);
    assert.equal(site.park, CLOSED.name);
    assert.equal(site.map.camera, camera, "The map doesn't move");
    const reopenedCount = REOPENED.filter((rink) => rink.isOpen).length;
    assert.ok(reopenedCount > OPEN_COUNT);
    assert.match(site.summary, new RegExp(`^${reopenedCount} ouvertes`));
    assert.equal(site.get("#mobile-open-count").textContent, ` (${reopenedCount})`);
    assert.equal(scroller.scrollTop, 120);
    const focused = site.document.activeElement?.closest(".rink");
    assert.ok(focused?.textContent?.includes(CLOSED.name), "Keeps the keyboard's place");

    // Also in the details
    site.getAll(".park-links a")[1]?.focus();
    await site.updateServer(toServer(RINKS));
    assert.match(site.parkText, /Fermée/);
    assert.equal(site.document.activeElement, site.getAll(".park-links a")[1]);

    // The place disappears from the city's site
    await site.updateServer(toServer(RINKS.filter((rink) => rink.name !== CLOSED.name)));
    assert.equal(site.park, null);
  });
}

test("new rinks are filtered like the others", async (t) => {
  const type = "Anneau de glace";
  const site = await Site.open(t, { path: `/fr?open=true&types=${type}`, drawing: null });
  assert.equal(site.cards.length, 0);
  await site.updateServer(
    toServer(RINKS.map((rink) => (rink.type === type ? { ...rink, isOpen: true } : rink)))
  );
  assert.equal(site.cards.length, countPlaces(getType(type)));
  assert.equal(site.query, `?open=true&types=${type}`.replace(/ /g, "+"));
  // Another type appears, which changes the menu
  await site.updateServer(toServer(REOPENED.map((rink, i) => (i ? rink : { ...rink, type: "Z" }))));
  assert.equal(site.getAll(`#type-filter input:checked`).length, 1);
  assert.ok(site.document.querySelector('#type-filter input[value="Z"]'));
});

test("says how old the data is, and warns after 2 hours", async (t) => {
  const site = await Site.open(t, { drawing: null });
  const getLine = () => site.get("#data-freshness").textContent;
  assert.equal(getLine(), "Données actualisées à l'instant");
  await site.updateServer({ ageMs: 4 * MINUTE_MS });
  assert.equal(getLine(), "Données actualisées il y a 4 minutes");
  await site.updateServer({ ageMs: 119.5 * MINUTE_MS, isCityDown: true });
  assert.equal(getLine(), "Données actualisées il y a 1 heure");
  assert.equal(site.warning, "");

  await site.settle(MINUTE_MS); // The page counts by itself too
  assert.equal(site.warning, `${OUTDATED} ${CANT_REACH} Dernière actualisation il y a 2 heures.`);
  assert.equal(site.cards.length, PLACES.length, "Still shows the rinks");

  await site.updateServer({ isCityDown: false });
  await site.updateServer({ ageMs: 50 * HOUR_MS });
  assert.equal(site.warning, `${OUTDATED} Dernière actualisation il y a 2 jours.`);
  await site.updateServer({ ageMs: 0 });
  assert.equal(site.warning, "");
});

test("only blames the city while the page can reach our server", async (t) => {
  const site = await Site.open(t, {
    drawing: null,
    path: "/en",
    server: { ageMs: 3 * HOUR_MS, isCityDown: true },
  });
  const title = "These conditions may be out of date.";
  const age = "Last refreshed 3 hours ago.";
  assert.equal(site.warning, `${title} We can't reach the city's site. ${age}`);
  await site.updateServer({ isReachable: false });
  assert.match(site.warning, /city's site/, "Short interruptions don't matter");
  await site.settle(10_000);
  assert.equal(site.warning, `${title} ${age}`);
  await site.updateServer({ isReachable: true });
  assert.match(site.warning, /city's site/);
});

for (const isMobile of [false, true]) {
  test(`${isMobile ? "phone" : "computer"}: without rinks, the map works and the rinks come later`, async (t) => {
    const type = REOPENED.find((rink) => rink.isOpen)?.type ?? "";
    const site = await Site.open(t, {
      isMobile,
      path: `/fr?open=true&types=${type}`,
      server: { rinks: null, isCityDown: true },
    });
    assert.equal(site.warning, `${CANT_LOAD} ${CANT_REACH} ${WILL_APPEAR}`);
    assert.equal(site.summary, "");
    assert.equal(site.get("#data-freshness").textContent, "");
    assert.equal(site.map.getZoom(), 11);
    if (isMobile) {
      await site.press("#mobile-data-warnings");
      assert.equal(site.isListOpen, false, "There is nothing to open");
    }

    await site.updateServer({ ...toServer(REOPENED), isCityDown: false });
    assert.equal(site.warning, "");
    const expected = REOPENED.filter((rink) => rink.isOpen && rink.type === type);
    assert.ok(expected.length > 0 && expected.length < RINKS.length);
    assert.equal(site.cards.length, countPlaces(expected), "Keeps the link's filters");
    await site.settle(); // The dots' pictures load first
    assert.ok(site.getCanvasDots().length > 0);
  });
}

test("our own server being down isn't the city's fault, and the page recovers", async (t) => {
  const site = await Site.open(t, { drawing: null, server: { isReachable: false } });
  assert.equal(site.warning, `${CANT_LOAD} ${WILL_APPEAR}`);
  await site.updateServer({ isReachable: true });
  assert.equal(site.warning, "");
  assert.equal(site.cards.length, PLACES.length);
});

test("the city having no rinks isn't an error", async (t) => {
  const site = await Site.open(t, { server: toServer([]) });
  assert.equal(site.warning, "");
  assert.equal(site.summary, "0 ouverte 0 fermée");
  assert.equal(site.get("#data-freshness").textContent, "Données actualisées à l'instant");
  await site.updateServer(toServer(RINKS));
  assert.equal(site.cards.length, PLACES.length);
});

test("only stays connected while it is on screen, and doesn't warn before it has asked", async (t) => {
  const site = await Site.open(t, { drawing: null });
  assert.equal(site.connectionCount, 1);
  assert.deepEqual(site.connectionUrls, ["/api/updates?first"]);
  await site.setVisible(false);
  assert.equal(site.connectionCount, 0);
  await site.settle(3 * HOUR_MS);
  assert.equal(site.warning, "", "The server is probably fine");
  await site.setVisible(true);
  assert.equal(site.connectionCount, 1);
  assert.equal(site.connectionUrls.at(-1), "/api/updates", "The logs know that it isn't new");
  assert.equal(site.warning, "");
  assert.equal(site.get("#data-freshness").textContent, "Données actualisées à l'instant");

  await site.setVisible(false);
  await site.settle(3 * HOUR_MS);
  await site.updateServer({ isReachable: false });
  await site.setVisible(true);
  assert.equal(site.warning, "");
  await site.settle(10_000);
  assert.equal(site.warning, `${OUTDATED} Dernière actualisation il y a 3 heures.`);
});

const IN_POINTE_CLAIRE: Rink = {
  ...CLOSED_RINK,
  ...{ name: "Parc Valois", hyperlink: "https://www.pointe-claire.ca/patinoires-exterieures" },
  ...{ city: "Pointe-Claire", source: "pointe-claire", pageName: "parc-valois" },
  ...{ lat: 45.45246, lng: -73.79406 },
};
const WITH_POINTE_CLAIRE = toServer([...RINKS, IN_POINTE_CLAIRE]);
const POINTE_CLAIRE_OUTDATED = "Les conditions à Pointe-Claire pourraient ne plus être à jour.";
const POINTE_CLAIRE_DOWN = { "pointe-claire": { ageMs: 3 * HOUR_MS, isCityDown: true } };

test("only warns about one city's old rinks while they are on screen", async (t) => {
  const site = await Site.open(t, {
    isMobile: true,
    server: { ...WITH_POINTE_CLAIRE, sources: POINTE_CLAIRE_DOWN },
  });
  const place = { lat: 45.45246, lng: -73.79406 };
  const warning = `${POINTE_CLAIRE_OUTDATED} ${CANT_REACH} Dernière actualisation il y a 3 heures.`;
  const moveTo = async (right: number): Promise<void> => {
    site.map.moveCamera({ center: shiftByPixels(place, { x: -right, y: 0 }, 13), zoom: 13 });
    await site.settle();
  };
  assert.equal(site.warning, "", "Phones first show Montreal without the West Island");
  await moveTo(200); // The map is 390 pixels wide
  assert.equal(site.warning, "");
  await moveTo(190);
  assert.equal(site.warning, warning);
  await moveTo(200);
  assert.equal(site.warning, warning, "The warning changes the map's size, but must not flicker");
  await moveTo(400);
  assert.equal(site.warning, "");

  await site.pressNear(place);
  assert.equal(site.park, "Parc Valois");
  assert.equal(site.get("#details .data-warnings").textContent?.trim(), warning);
  await site.updateServer({ sources: {} });
  assert.equal(site.warning, "");
});

test("a city's rinks get old by themselves too, and only one warning shows if all of them are", async (t) => {
  const site = await Site.open(t, {
    path: "/en/rinks/pointe-claire/parc-valois",
    server: {
      ...WITH_POINTE_CLAIRE,
      sources: { "pointe-claire": { ageMs: 119.5 * MINUTE_MS, isCityDown: false } },
    },
  });
  assert.equal(site.warning, "");
  await site.settle(MINUTE_MS);
  const title = "Pointe-Claire's rinks may be out of date.";
  assert.equal(site.warning, `${title} Last refreshed 2 hours ago.`);

  await site.updateServer({ sources: POINTE_CLAIRE_DOWN });
  assert.equal(
    site.warning,
    `${title} We can't reach the city's site. Last refreshed 3 hours ago.`
  );
  await site.updateServer({ isReachable: false });
  await site.settle(10_000);
  assert.equal(site.warning, `${title} Last refreshed 3 hours ago.`, "We can't tell anymore");

  await site.updateServer({ isReachable: true, ageMs: 4 * HOUR_MS, sources: {} });
  assert.equal(site.warning, "These conditions may be out of date. Last refreshed 4 hours ago.");
});

test("doesn't warn about old rinks while it downloads the new ones", async (t) => {
  const site = await Site.open(t, { drawing: null });
  const reopenedCount = REOPENED.filter((rink) => rink.isOpen).length;
  await site.setVisible(false);
  await site.settle(3 * HOUR_MS);
  await site.updateServer({ ...toServer(REOPENED), downloadMs: 2 * MINUTE_MS });
  await site.setVisible(true);
  assert.equal(site.warning, "");
  await site.settle(MINUTE_MS); // The page also checks every minute
  assert.equal(site.warning, "");
  await site.settle(MINUTE_MS);
  assert.equal(site.warning, "");
  assert.match(site.summary, new RegExp(`^${reopenedCount} ouvertes`));

  // But if that fails, the old ones are all that it has
  await site.setVisible(false);
  await site.settle(3 * HOUR_MS);
  await site.updateServer({ ...toServer(RINKS), downloadMs: 5000 });
  await site.setVisible(true);
  assert.equal(site.warning, "");
  await site.updateServer({ isReachable: false });
  await site.settle(5000);
  assert.equal(site.warning, `${OUTDATED} Dernière actualisation il y a 3 heures.`);
});

test("doesn't miss what changes during a download", async (t) => {
  const site = await Site.open(t, { drawing: null });
  const { downloadCount } = site;
  await site.updateServer({ ...toServer(REOPENED), downloadMs: 5000 });
  await site.updateServer(toServer(REOPENED.slice(1)));
  await site.settle(5000);
  await site.settle(5000);
  assert.equal(site.downloadCount, downloadCount + 2);
  assert.equal(site.cards.length, countPlaces(REOPENED.slice(1)));
});
