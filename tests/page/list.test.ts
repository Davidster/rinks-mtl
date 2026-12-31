/**
 * Checks for the list, the filters and the search, which exist twice: for phones and for computers.
 * Google Maps is blocked in these, so they also check that the site works without it.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { countPlaces, OPEN_COUNT, PLACES, RINKS, Site } from "./site.js";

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
  const press = (selector: string) => slides(() => site.press(selector));

  for (const filter of ["#mobile-show-open-only", "#mobile-show-multiple-rinks"]) {
    assert.ok(await press(filter), `${filter} on`);
    assert.ok(!(await press(filter)), `${filter} off`);
  }
  assert.ok(!(await press("#mobile-near-me")), "It isn't a filter");

  assert.ok(!(await press(`${maintenance} summary`)));
  assert.ok(await press(`${maintenance} input[value="yesterday"]`), "Its menu closes");
  assert.ok(!(await press(`${maintenance} .chip-clear`)));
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

  test(`${device}: the menu filters by maintenance`, async (t) => {
    const site = await Site.open(t, { isMobile, drawing: null });

    const maintenance = `${chips} .maintenance-menu`;
    const getMaintenance = () => site.get(`${maintenance} .maintenance-summary`).textContent;
    await site.press(`${maintenance} summary`);
    assert.ok(site.get(maintenance).hasAttribute("open"));
    await site.press(`${maintenance} input[value="yesterday"]`);
    assert.ok(!site.get(maintenance).hasAttribute("open"), "Closes once something is picked");
    assert.equal(getMaintenance(), "Mises à jour depuis hier");
    assert.equal(site.query, "?updated=yesterday");
    const recentCount = countPlaces(
      RINKS.filter(({ lastUpdated }) => (lastUpdated ?? "") >= "2026-12-21T05:00") // Montreal's midnight
    );
    assert.ok(recentCount > 0);
    assert.equal(site.cards.length, recentCount);
    await site.press(`${maintenance} .chip-clear`);
    assert.equal(site.cards.length, PLACES.length);
    assert.equal(getMaintenance(), "Mises à jour récemment");
    assert.ok(!site.get(maintenance).hasAttribute("open"));

    // It closes when something else is pressed
    await site.press(`${maintenance} summary`);
    assert.ok(site.get(maintenance).hasAttribute("open"));
    await site.press("h1");
    assert.ok(!site.get(maintenance).hasAttribute("open"));
  });

  test(`${device}: a switch includes rinks with no update time in recent updates`, async (t) => {
    const undated = RINKS.slice(0, 3).map((rink, index) => ({
      ...rink,
      ...{ lat: 45.5 + index / 100, name: `Parc ${index}`, isOpen: index === 0 },
      ...{ lastUpdated: null, lastUpdatedRaw: "" },
    }));
    const rinks = [...RINKS, ...undated];
    const server = { rinks: { en: rinks, fr: rinks } };
    const site = await Site.open(t, { isMobile, drawing: null, server });
    const scroller = isMobile ? "#mobile-list-scroller" : ".sidebar .rinks-list-container";
    const label = site.get(`${scroller} .undated-switch`);
    const pickUpdated = async (value: string): Promise<void> => {
      await site.press(`${chips} .maintenance-menu summary`);
      await site.press(`${chips} .maintenance-menu input[value="${value}"]`);
    };
    assert.ok(label.hidden, "The filter is off");

    await pickUpdated("7d");
    const recentCount = site.cards.length;
    assert.ok(!label.hidden);
    assert.equal(label.textContent?.trim(), "Inclure 3 patinoires sans heure de mise à jour");
    await site.press(site.id("include-undated"));
    assert.equal(site.cards.length, recentCount + 3);
    assert.equal(site.query, "?updated=7d&undated=true");
    assert.equal(label.textContent?.trim(), "Inclure 3 patinoires sans heure de mise à jour");

    await site.press(site.id("show-open-only"));
    assert.equal(label.textContent?.trim(), "Inclure 1 patinoire sans heure de mise à jour");
    await site.search("montreal nord");
    assert.ok(label.hidden, "There is nothing to include");
    assert.equal(site.query, "?open=true&search=montreal+nord&updated=7d&undated=true");
    await site.press(site.id("search-clear"));
    assert.ok(!label.hidden);

    // Off again with the filter, like in the link
    await pickUpdated("all");
    assert.ok(label.hidden);
    assert.equal(site.query, "?open=true");
    await pickUpdated("today");
    assert.equal(site.query, "?open=true&updated=today");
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
