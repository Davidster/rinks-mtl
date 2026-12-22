/**
 * Checks for the list, the filters and the search, which exist twice: for phones and for computers.
 * Google Maps is blocked in these, so they also check that the site works without it.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { SAVED_ON } from "../data/savedOn.js";
import { countType, OPEN_COUNT, RINKS, Site } from "./site.js";

const DAY_MS = 24 * 60 * 60 * 1000;

for (const isMobile of [false, true]) {
  const chips = isMobile ? "#mobile-chips" : ".sidebar";
  const device = isMobile ? "phone" : "computer";

  test(`${device}: shows every rink, open ones first, and filters open ones`, async (t) => {
    const site = await Site.open(t, { isMobile, drawing: null });
    assert.equal(site.rinks.length, RINKS.length);
    assert.equal(site.summary, `${OPEN_COUNT} ouvertes ${RINKS.length - OPEN_COUNT} fermées`);
    const states = site.rinks.map((rink) => rink.classList.contains("open"));
    assert.ok(states.slice(0, OPEN_COUNT).every(Boolean));
    assert.ok(!states.slice(OPEN_COUNT).some(Boolean));
    assert.equal(site.query, "");

    await site.press(site.id("show-open-only"));
    assert.equal(site.rinks.length, OPEN_COUNT);
    assert.equal(site.summary, `${OPEN_COUNT} sur ${RINKS.length} patinoires`);
    assert.equal(site.query, "?open=true");
    await site.press(site.id("show-open-only"));
    assert.equal(site.rinks.length, RINKS.length);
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
    assert.equal(getMaintenance(), "Entretien il y a moins de 24 h");
    assert.equal(site.query, "?updated=24h");
    const recentCount = RINKS.filter(
      ({ lastUpdated }) => SAVED_ON.getTime() - Date.parse(lastUpdated ?? "") <= DAY_MS
    ).length;
    assert.ok(recentCount > 0);
    assert.equal(site.rinks.length, recentCount);
    await site.press(`${maintenance} .chip-clear`);
    assert.equal(site.rinks.length, RINKS.length);
    assert.equal(getMaintenance(), "Entretien récent");
    assert.ok(!site.get(maintenance).hasAttribute("open"));

    const types = `${chips} .type-filter-details`;
    const getTypes = () => site.get(`${types} .type-filter-summary`).textContent;
    const [first, second] = ["Anneau de glace", "Patinoire Bleu Blanc Bouge"] as const;
    assert.ok(countType(first) > 0 && countType(second) > 0);
    await site.press(`${types} summary`);
    await site.press(`${types} input[value="${first}"]`);
    assert.equal(site.rinks.length, countType(first));
    assert.equal(getTypes(), "Type de patinoire (1 sélectionné)");
    assert.ok(site.get(types).hasAttribute("open"), "Stays open to pick more");
    await site.press(`${types} input[value="${second}"]`);
    assert.equal(site.rinks.length, countType(first) + countType(second));
    assert.equal(getTypes(), "Type de patinoire (2 sélectionnés)");
    assert.equal(site.query.replace(/\+/g, " "), `?types=${first},${second}`);
    await site.pressKey("Escape");
    assert.ok(!site.get(types).hasAttribute("open"));
    await site.press(`${types} .chip-clear`);
    assert.equal(site.rinks.length, RINKS.length);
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
    assert.deepEqual(new Set(site.rinkNames), new Set(expected.map((rink) => rink.name)));
    assert.equal(site.get(".rinks-list .highlight").textContent, "François-Perrault");
    assert.equal(site.query, "?search=francois+perrault");
    assert.ok(!clearButton.classList.contains("hidden"));
    assert.equal(site.isListOpen, isMobile, "Phones show the results over the map");

    // Offers to turn the filters off if they hide what was searched
    await site.press(site.id("show-open-only"));
    assert.equal(site.rinks.length, 0);
    const list = site.get(site.id("rinks-list"));
    assert.match(list.textContent ?? "", /Aucun résultat avec vos filtres\./);
    await site.press(`${site.id("rinks-list")} .show-hidden-rinks`);
    assert.equal(site.rinks.length, expected.length);
    assert.equal(site.query, "?search=francois+perrault");

    await site.press(clearButton);
    assert.equal(site.rinks.length, RINKS.length);
    assert.equal(site.query, "");
    assert.ok(clearButton.classList.contains("hidden"));
  });
}
