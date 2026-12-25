/**
 * Checks for the list, the filters and the search, which exist twice: for phones and for computers.
 * Google Maps is blocked in these, so they also check that the site works without it.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { SAVED_ON } from "../data/savedOn.js";
import { countPlaces, getType, OPEN_COUNT, PLACES, RINKS, Site } from "./site.js";

const DAY_MS = 24 * 60 * 60 * 1000;

test("phone: the row of chips slides back to its start when a filter is turned on", async (t) => {
  const site = await Site.open(t, { isMobile: true, drawing: null });
  const row = site.get(".mobile-chips-scroller");
  /** Does something while the row is scrolled, and gets whether it slid back */
  const slides = async (act: () => Promise<void>): Promise<boolean> => {
    row.scrollLeft = 200;
    await act();
    return row.scrollLeft === 0;
  };
  const maintenance = "#mobile-chips .maintenance-menu";
  const types = "#mobile-chips .type-filter-details";
  const press = (selector: string) => slides(() => site.press(selector));

  for (const filter of ["#mobile-show-open-only", "#mobile-show-multiple-rinks"]) {
    assert.ok(await press(filter), `${filter} on`);
    assert.ok(!(await press(filter)), `${filter} off`);
  }
  assert.ok(!(await press("#mobile-near-me")), "It isn't a filter");

  assert.ok(!(await press(`${maintenance} summary`)));
  assert.ok(await press(`${maintenance} input[value="24h"]`), "Its menu closes");
  assert.ok(!(await press(`${maintenance} .chip-clear`)));

  // The chip of an open menu keeps its place, which the CSS gives it otherwise
  const [first, second] = site.getAll(`${types} input`);
  assert.ok(first && second);
  assert.ok(!(await press(`${types} summary`)));
  for (const type of [first, second]) {
    assert.ok(!(await slides(() => site.press(type))), "People can still be picking types");
    assert.equal(site.get(types).style.order, "0");
  }
  assert.ok(!(await press(`${maintenance} summary`)), "Another menu is open");
  assert.equal(site.get(types).style.order, "0");
  assert.ok(await slides(() => site.pressKey("Escape")));
  assert.equal(site.get(types).style.order, "");

  await site.press(`${types} summary`);
  assert.equal(site.get(types).style.order, "-1");
  assert.ok(!(await slides(() => site.pressKey("Escape"))), "It was already on");
});

for (const isMobile of [false, true]) {
  const chips = isMobile ? "#mobile-chips" : ".sidebar";
  const device = isMobile ? "phone" : "computer";

  test(`${device}: shows every park, open ones first, and filters open ones`, async (t) => {
    const site = await Site.open(t, { isMobile, drawing: null });
    assert.equal(site.cards.length, PLACES.length);
    assert.equal(site.summary, `${OPEN_COUNT} ouvertes ${RINKS.length - OPEN_COUNT} fermées`);
    const openPlaceCount = PLACES.filter((place) => place.isOpen).length;
    const states = site.cards.map((card) => card.classList.contains("open"));
    assert.ok(states.slice(0, openPlaceCount).every(Boolean));
    assert.ok(!states.slice(openPlaceCount).some(Boolean));
    assert.equal(site.query, "");

    await site.press(site.id("show-open-only"));
    assert.equal(site.cards.length, openPlaceCount);
    assert.equal(site.summary, `${OPEN_COUNT} sur ${RINKS.length} patinoires`);
    assert.equal(site.query, "?open=true");
    await site.press(site.id("show-open-only"));
    assert.equal(site.cards.length, PLACES.length);
    assert.equal(site.query, "");
  });

  test(`${device}: the menus filter by maintenance and rink type`, async (t) => {
    const site = await Site.open(t, { isMobile, drawing: null });

    const maintenance = `${chips} .maintenance-menu`;
    const getMaintenance = () => site.get(`${maintenance} .maintenance-summary`).textContent;
    await site.press(`${maintenance} summary`);
    assert.ok(site.get(maintenance).hasAttribute("open"));
    await site.press(`${maintenance} input[value="24h"]`);
    assert.ok(!site.get(maintenance).hasAttribute("open"), "Closes once something is picked");
    assert.equal(getMaintenance(), "Mises à jour il y a moins de 24 h");
    assert.equal(site.query, "?updated=24h");
    const recentCount = countPlaces(
      RINKS.filter(
        ({ lastUpdated }) => SAVED_ON.getTime() - Date.parse(lastUpdated ?? "") <= DAY_MS
      )
    );
    assert.ok(recentCount > 0);
    assert.equal(site.cards.length, recentCount);
    await site.press(`${maintenance} .chip-clear`);
    assert.equal(site.cards.length, PLACES.length);
    assert.equal(getMaintenance(), "Mises à jour récemment");
    assert.ok(!site.get(maintenance).hasAttribute("open"));

    const types = `${chips} .type-filter-details`;
    const getTypes = () => site.get(`${types} .type-filter-summary`).textContent;
    const [first, second] = ["Anneau de glace", "Patinoire Bleu Blanc Bouge"] as const;
    assert.ok(getType(first).length > 0 && getType(second).length > 0);
    await site.press(`${types} summary`);
    await site.press(`${types} input[value="${first}"]`);
    assert.equal(site.cards.length, countPlaces(getType(first)));
    assert.equal(getTypes(), "Type de patinoire (1 sélectionné)");
    assert.ok(site.get(types).hasAttribute("open"), "Stays open to pick more");
    await site.press(`${types} input[value="${second}"]`);
    const both = [...getType(first), ...getType(second)];
    assert.equal(site.cards.length, countPlaces(both));
    assert.equal(site.summary, `${both.length} sur ${RINKS.length} patinoires`);
    assert.equal(getTypes(), "Type de patinoire (2 sélectionnés)");
    assert.equal(site.query.replace(/\+/g, " "), `?types=${first},${second}`);
    await site.pressKey("Escape");
    assert.ok(!site.get(types).hasAttribute("open"));
    await site.press(`${types} .chip-clear`);
    assert.equal(site.cards.length, PLACES.length);
    assert.equal(getTypes(), "Type de patinoire");

    // Menus close when something else is pressed
    const getOpen = () =>
      [maintenance, types].filter((menu) => site.get(menu).hasAttribute("open"));
    await site.press(`${maintenance} summary`);
    assert.deepEqual(getOpen(), [maintenance]);
    await site.press(`${types} summary`);
    assert.deepEqual(getOpen(), [types]);
    await site.press("h1");
    assert.deepEqual(getOpen(), []);
  });

  test(`${device}: searches while typing`, async (t) => {
    const site = await Site.open(t, { isMobile, drawing: null });
    const clearButton = site.get(site.id("search-clear"));
    assert.ok(clearButton.classList.contains("hidden"));
    await site.search("francois perrault");
    const expected = RINKS.filter((rink) => /François-Perrault/.test(rink.name));
    assert.deepEqual(site.cardNames, ["Parc François-Perrault"]);
    assert.equal(site.get(".rinks-list .highlight").textContent, "François-Perrault");
    assert.equal(site.query, "?search=francois+perrault");
    assert.ok(!clearButton.classList.contains("hidden"));
    assert.equal(site.isListOpen, isMobile, "Phones show the results over the map");

    // Offers to turn the filters off if they hide what was searched
    await site.press(site.id("show-open-only"));
    assert.equal(site.cards.length, 0);
    const list = site.get(site.id("rinks-list"));
    assert.match(list.textContent ?? "", /Aucun résultat avec vos filtres\./);
    await site.press(`${site.id("rinks-list")} .show-hidden-rinks`);
    assert.equal(site.cards.length, countPlaces(expected));
    assert.equal(site.summary, `${expected.length} sur ${RINKS.length} patinoires`);
    assert.equal(site.query, "?search=francois+perrault");

    await site.press(clearButton);
    assert.equal(site.cards.length, PLACES.length);
    assert.equal(site.query, "");
    assert.ok(clearButton.classList.contains("hidden"));
  });
}
