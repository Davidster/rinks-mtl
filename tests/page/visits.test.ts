/**
 * What is sent to GoatCounter, by its real script. Nothing leaves the computer: these only look at what
 * the browser would send.
 */

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { getClientTranslations } from "../../src/public/translations.js";
import { CLOSED, OPEN, RINKS, Site, type SiteOptions } from "./site.js";

/** Every button, link and field that isn't counted, on purpose. Ask the user before adding to this. */
const NOT_COUNTED = [
  // These open or close something that is counted as a page
  ".rink-name a",
  ".all-rinks",
  ".language-link",
  // These undo or close something, or only show more options
  ".search-box-clear",
  ".chip-clear",
  ".chip-menu > summary",
  '.maintenance-menu input[value="all"]',
  'input[name="colors"][value="auto"]',
  ".show-hidden-rinks",
  "#about-close",
  "#list-toggle",
  // Shows the search field on phones. Searches are counted.
  "#mobile-search-open",
  // In the information window, which is counted
  "#about-sheet .sheet-subtitle a",
  ".counting summary",
  ".counting a",
  // Counted as analytics-off when it is turned off, by initCountSwitch
  "#count-visits",
];

const ENDPOINT = "https://patinoiresmtl.goatcounter.com/count?";

/** Opens the live site, with GoatCounter's script */
async function openLive(t: TestContext, options: SiteOptions = {}): Promise<Site> {
  const site = await Site.open(t, { isLive: true, ...options });
  site.loadGoatCounter();
  return site;
}

function read(beacon: string): URLSearchParams {
  assert.ok(beacon.startsWith(ENDPOINT), beacon);
  return new URLSearchParams(beacon.slice(ENDPOINT.length));
}

/** Gets the names of the pages and clicks that were sent since the last time */
function takeNames(site: Site): readonly (string | null)[] {
  return site.beacons.splice(0).map((beacon) => {
    const params = read(beacon);
    const name = params.get("p");
    assert.equal(params.get("e"), name?.startsWith("/") ? null : "true", "Only clicks are events");
    return name;
  });
}

for (const isMobile of [false, true]) {
  const device = isMobile ? "phone" : "computer";

  test(`${device}: counts the list and every park that is opened`, async (t) => {
    const site = await openLive(t, { isMobile });
    assert.deepEqual(takeNames(site), ["/fr"]);
    await site.pressNear(CLOSED);
    const closedPath = site.path;
    assert.ok(closedPath.startsWith("/fr/patinoires/"));
    assert.equal(read(site.beacons[0] ?? "").get("t"), site.document.title);
    assert.deepEqual(takeNames(site), [closedPath]);
    await site.pressNear(CLOSED);
    assert.deepEqual(takeNames(site), [], "It was already open");
    await site.pressNear(OPEN);
    assert.deepEqual(takeNames(site), [site.path]);
    const openPath = site.path;
    await site.goBack();
    assert.deepEqual(takeNames(site), ["/fr"]);
    await site.goBack({ isForward: true });
    assert.deepEqual(takeNames(site), [openPath]);
    await site.press(".all-rinks");
    assert.deepEqual(takeNames(site), ["/fr"]);

    // New rinks aren't a new visit
    await site.updateServer({ rinks: { en: [], fr: [] } });
    assert.deepEqual(takeNames(site), []);

    // From its own address, a park only counts once
    const park = await openLive(t, { isMobile, path: `${closedPath}?open=true` });
    assert.equal(park.park, CLOSED.name);
    assert.deepEqual(takeNames(park), [closedPath]);
  });

  test(`${device}: counts what is pressed, but not what is turned off`, async (t) => {
    const visitor = { latitude: 45.51234, longitude: -73.61234, accuracy: 20 };
    const site = await openLive(t, { isMobile, visitor });
    const chips = isMobile ? "#mobile-chips" : ".sidebar";
    takeNames(site);
    for (const [selector, name] of [
      [site.id("near-me"), "near-me"],
      [site.id("show-open-only"), "filter-open"],
      [site.id("show-multiple-rinks"), "filter-multiple"],
    ] as const) {
      await site.press(selector);
      assert.deepEqual(takeNames(site), [name]);
      await site.press(selector);
      assert.deepEqual(takeNames(site), [], `${name} was turned off`);
    }
    await site.press(`${chips} .maintenance-menu input[value="yesterday"]`);
    assert.deepEqual(takeNames(site), ["filter-updated"]);
    const undated = RINKS.map((rink, index) => (index > 0 ? rink : { ...rink, lastUpdated: null }));
    await site.updateServer({ rinks: { en: undated, fr: undated } });
    await site.press(site.id("include-undated"));
    assert.deepEqual(takeNames(site), ["filter-undated"]);
    await site.press(`${chips} .maintenance-menu .chip-clear`);
    assert.deepEqual(takeNames(site), []);
    await site.press("#locate-button");
    await site.press("#info-button");
    for (const colors of ["dark", "light", "auto"]) {
      await site.press(`input[name="colors"][value="${colors}"]`);
    }
    await site.press("#about-close");
    assert.deepEqual(takeNames(site), ["locate", "about", "colors-dark", "colors-light"]);

    await site.pressNear(OPEN);
    takeNames(site);
    site.clickWith('[data-count="directions"]', "ctrlKey");
    site.clickWith('[data-count="city-page"]', "ctrlKey");
    assert.deepEqual(takeNames(site), ["directions", "city-page"]);
  });
}

test("never sends what people search for, or where they are", async (t) => {
  const secret = "ma rue secrete";
  const site = await openLive(t, {
    path: `/fr?open=true&search=${secret}`,
    visitor: { latitude: 45.51234, longitude: -73.61234, accuracy: 20 },
    isLocationAllowed: true,
    referrer: `https://www.example.com/results?q=${secret}#${secret}`,
  });
  assert.match(site.query, /search=ma/, "It is in the address");
  assert.equal(read(site.beacons[0] ?? "").get("r"), "https://www.example.com/results");
  await site.search(`${secret} 2`);
  await site.search(`${secret} 23`);
  await site.press("#near-me");
  await site.press("#locate-button");
  await site.press("#search-clear"); // It hides the park
  await site.pressNear(OPEN);
  await site.search(secret);
  assert.match(site.query, /search=ma/);
  site.clickWith('[data-count="directions"]', "ctrlKey");
  await site.goBack();

  const sent = [...site.beacons];
  assert.deepEqual(
    takeNames(site).filter((name) => name === "search"),
    ["search"],
    "Only says once that there was a search"
  );
  assert.ok(sent.length >= 7);
  for (const beacon of sent) {
    const params = read(beacon);
    assert.deepEqual(
      [...params.keys()].filter((key) => !["p", "t", "r", "e", "s", "b", "rnd"].includes(key)),
      [],
      "Only sends what we know about"
    );
    params.delete("rnd"); // Random
    assert.doesNotMatch(params.toString(), /secret|search=|open=|45\.|73\./);
    assert.doesNotMatch(params.get("p") ?? "", /[?#]/);
  }
});

test("doesn't say that visitors came from our own site", async (t) => {
  // Browsers send the whole address between pages of the same site, like after changing the language
  const site = await openLive(t, {
    path: "/en",
    referrer: "https://patinou.ca/fr?search=secret",
  });
  assert.equal(read(site.beacons[0] ?? "").get("r"), null);
  assert.equal(read(site.beacons[0] ?? "").get("t"), getClientTranslations("en").siteTitle);
});

test("a park that doesn't exist counts as the list", async (t) => {
  const site = await openLive(t, { path: "/fr/patinoires/secret" });
  assert.deepEqual(takeNames(site), ["/fr"]);
});

test("waits until the page is on screen", async (t) => {
  const site = await Site.open(t, { isLive: true });
  await site.setVisible(false);
  site.loadGoatCounter();
  assert.deepEqual(site.beacons, []);
  await site.setVisible(true);
  assert.deepEqual(takeNames(site), ["/fr"]);
  await site.setVisible(false);
  await site.setVisible(true);
  assert.deepEqual(takeNames(site), []);
});

test("the site works the same if GoatCounter's script is blocked or fails", async (t) => {
  const site = await Site.open(t, { isLive: true });
  await site.press("#show-open-only");
  await site.pressNear(OPEN);
  assert.equal(site.park, OPEN.name);
  assert.deepEqual(site.beacons, []);

  // Like in browsers that block storage
  site.loadGoatCounter();
  site.beacons.length = 0;
  Object.assign(site.document.defaultView?.goatcounter ?? {}, {
    count: () => {
      throw new Error("Blocked");
    },
  });
  await site.goBack();
  assert.equal(site.park, null);
  assert.deepEqual(site.beacons, []);
});

test("people who turned counting off aren't counted", async (t) => {
  const site = await Site.open(t, { isLive: true });
  site.document.defaultView?.localStorage.setItem("skipgc", "t");
  site.loadGoatCounter();
  assert.ok(!site.get("#count-visits").matches(":checked"), "The switch shows it");
  await site.pressNear(OPEN);
  assert.deepEqual(site.beacons, []);
});

test("the switch in the information window turns counting off and on right away", async (t) => {
  const site = await openLive(t);
  takeNames(site);
  const toggle = site.get("#count-visits");
  const storage = site.document.defaultView?.localStorage;
  assert.ok(toggle.matches(":checked"));
  await site.press(toggle);
  assert.ok(!toggle.matches(":checked"));
  assert.deepEqual(takeNames(site), ["analytics-off"], "The last thing that is sent");
  assert.equal(storage?.getItem("skipgc"), "t", "Stays off the next time");
  await site.pressNear(OPEN);
  await site.press("#show-open-only");
  assert.deepEqual(site.beacons, []);
  await site.press(toggle);
  assert.ok(toggle.matches(":checked"));
  assert.equal(storage?.getItem("skipgc"), null);
  assert.deepEqual(site.beacons, []);
  await site.goBack();
  assert.deepEqual(takeNames(site), ["/fr"]);
});

test("nothing is counted while developing", async (t) => {
  const site = await Site.open(t);
  assert.doesNotMatch(site.document.documentElement.outerHTML, /data-goatcounter|count\.js/i);
  await site.press("#show-open-only");
  await site.pressNear(OPEN);
  assert.deepEqual(site.beacons, []);
});

test("every button, link and field is counted, or isn't on purpose", async (t) => {
  const site = await Site.open(t);
  await site.pressNear(OPEN);
  const forgotten = site
    .getAll("a, button, input, select, textarea, summary")
    .filter(
      (element) => !element.matches(`[data-count], [hidden]:not(button), ${NOT_COUNTED.join()}`)
    )
    .map((element) => element.outerHTML.slice(0, 200));
  assert.deepEqual(
    forgotten,
    [],
    'Add data-count, or add it to NOT_COUNTED (see "Counting visits" in AGENTS.md)'
  );
});
