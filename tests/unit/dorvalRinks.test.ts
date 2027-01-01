import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { CityUnreachableError } from "../../src/parsers/cityPage.js";
import { DORVAL_MAP_URL, DORVAL_URLS, getDorvalRinks } from "../../src/parsers/dorvalRinks.js";
import { getDorvalPage, getLogsToCheck, hideLogs, ignoreRobotsTxt } from "./fakeCity.js";

hideLogs();
ignoreRobotsTxt();

const SAVED = { en: getDorvalPage("en"), fr: getDorvalPage("fr") };

/**
 * Replaces Dorval's site until the test ends.
 * @param map - What its interactive map loads, or null if that is down
 */
function usePages(t: TestContext, pages: typeof SAVED, map: string | null = null): void {
  t.mock.method(globalThis, "fetch", (input: string) => {
    if (input === DORVAL_MAP_URL) {
      return Promise.resolve(new Response(map, { status: map === null ? 503 : 200 }));
    }
    return Promise.resolve(new Response(input === DORVAL_URLS.en ? pages.en : pages.fr));
  });
}

/** Changes the saved pages, in the first place that has this text in each language */
function edit(
  en: readonly [from: RegExp, to: string],
  fr: readonly [from: RegExp, to: string]
): typeof SAVED {
  assert.ok(SAVED.en.search(en[0]) !== -1 && SAVED.fr.search(fr[0]) !== -1);
  return { en: SAVED.en.replace(...en), fr: SAVED.fr.replace(...fr) };
}

test("reads every rink on the saved pages, but not the snow hills", async (t) => {
  assert.ok(SAVED.en.includes("Snow Hill behind"));
  const logs = getLogsToCheck(t);
  usePages(t, SAVED);
  const { en, fr } = await getDorvalRinks();
  assert.deepEqual(
    en.map(({ name, type, isOpen }) => [name, type, isOpen]),
    [
      ["Refrigerated Covered Rink", "Refrigerated Covered Rink", true],
      ["Surrey Aquatic and Community Centre", "Outdoor Ice Rink", false],
      ["Courtland Park", "Outdoor Ice Rink", false],
      ["Saint-Charles Park", "Outdoor Ice Rink", false],
      ["Pine Beach Park", "Ice surface", false],
      ["Arboretum Trail", "Ice surface", false],
    ]
  );
  const summarize = (rinks: typeof en) => rinks.map(({ lat, lng, isOpen }) => [lat, lng, isOpen]);
  assert.deepEqual(summarize(en), summarize(fr));
  for (const [rinks, page] of [
    [en, SAVED.en],
    [fr, SAVED.fr],
  ] as const) {
    for (const { name, address, lat, lng, hyperlink } of rinks) {
      assert.ok(address, name);
      assert.ok(Math.abs((lat ?? 0) - 45.447) < 0.01, `${name} is in Dorval`);
      assert.ok(Math.abs((lng ?? 0) + 73.751) < 0.025, `${name} is in Dorval`);
      assert.ok(page.includes(`id="accordion-${hyperlink.split("#")[1]}"`), "Links to its card");
    }
    assert.equal(new Set(rinks.map(({ pageName }) => pageName)).size, 6, "Addresses are unique");
  }
  assert.deepEqual(logs, []);
});

test("reads all the details of a rink, which has no date", async (t) => {
  usePages(t, SAVED);
  const { en, fr } = await getDorvalRinks();
  const both = {
    ...{ lastUpdatedRaw: "", lastUpdated: null, isOpen: false },
    ...{ city: "Dorval", source: "dorval", lat: 45.44432, lng: -73.76765 },
  };
  assert.deepEqual(en[2], {
    ...both,
    ...{ type: "Outdoor Ice Rink", iceStatus: "Closed" },
    ...{ name: "Courtland Park", address: "291 Stream Avenue", pageName: "courtland-park" },
    hyperlink: `${DORVAL_URLS.en}#outdoor-ice-rink-stream-avenue`,
  });
  assert.deepEqual(fr[2], {
    ...both,
    ...{ type: "Patinoire extérieure", iceStatus: "Fermée" },
    ...{ name: "Parc Courtland", address: "291, avenue Stream", pageName: "parc-courtland" },
    hyperlink: `${DORVAL_URLS.fr}#patinoire-exterieure-avenue-stream`,
  });
});

test("a status that it doesn't know counts as closed, and is logged", async (t) => {
  for (const [en, fr, isOpen, message] of [
    ["Ouverte", "Ouvert", true, null],
    ["Closed", "Fermé", false, null],
    ["Open in part", "Partiellement ouverte", false, /new status.*"Open in part"/],
    ["Closed", "Ouverte", false, /don't agree about Refrigerated Covered Rink/],
  ] as const) {
    const logs = getLogsToCheck(t);
    usePages(t, edit([/>Open</, `>${en}<`], [/>Ouverte</, `>${fr}<`]));
    const rinks = await getDorvalRinks();
    assert.equal(rinks.en[0]?.isOpen, isOpen, en);
    if (message) {
      assert.match(logs[0] ?? "", message);
    } else {
      assert.deepEqual(logs, []);
    }
  }
});

test("a new place is where the city's map says, until someone adds it", async (t) => {
  const anchors = {
    en: "outdoor-ice-rink-stream-avenue",
    fr: "patinoire-exterieure-avenue-stream",
  };
  const rename = (page: string, from: string, to: string) =>
    page.replace(`"accordion-${from}"`, `"accordion-${to}"`);
  const pages = {
    en: rename(SAVED.en, anchors.en, "new-rink"),
    fr: rename(SAVED.fr, anchors.fr, "nouvelle-patinoire"),
  };
  // Like the city's file
  const makeMap = (slug: string) =>
    `{"status":"success","data":{"pois":[{"id":269,"slug":"district-1","position":{"lat":null,"lng":null},"kml":null},{"id":500,"title":"Patinoire","slug":"${slug}","position":{"lat":45.44432,"lng":-73.76765},"kml":null}]}}`;

  for (const [reason, saved, map, isOnMap] of [
    ["it is on the map", pages, makeMap("nouvelle-patinoire"), { en: true, fr: true }],
    ["it isn't on the map", pages, makeMap("autre"), { en: false, fr: false }],
    ["the map is down", pages, null, { en: false, fr: false }],
    [
      "only the French page has it",
      { ...pages, en: SAVED.en },
      makeMap("nouvelle-patinoire"),
      { en: true, fr: true },
    ],
    [
      "only the English page has it",
      { ...pages, fr: SAVED.fr },
      makeMap("nouvelle-patinoire"),
      { en: false, fr: true },
    ],
  ] as const) {
    await t.test(`when ${reason}`, async (t) => {
      const logs = getLogsToCheck(t);
      usePages(t, saved, map);
      const { en, fr } = await getDorvalRinks();
      assert.deepEqual([en.length, fr.length], [6, 6]);
      assert.deepEqual(
        [en[2]?.lat !== undefined, fr[2]?.lat !== undefined],
        [isOnMap.en, isOnMap.fr]
      );
      const newRinks = [en[2], fr[2]].filter((rink) => /new|nouvelle/.test(rink?.pageName ?? ""));
      assert.equal(logs.length, newRinks.length);
      assert.ok(newRinks.length > 0);
      for (const [index, rink] of newRinks.entries()) {
        assert.match(rink?.name ?? "", /^(Courtland Park Outdoor|Patinoire extérieure du parc)/);
        assert.equal(rink?.type, rink?.name, "The city's title");
        assert.equal(rink?.address, "");
        assert.ok(rink?.hyperlink.endsWith(`#${rink.pageName}`));
        if (rink?.lat !== undefined) {
          assert.deepEqual([rink.lat, rink.lng], [45.44432, -73.76765]);
        }
        const where =
          rink?.lat === undefined ? /which is not on the map/ : /where the city's map says/;
        assert.ok(
          logs.some((line) => where.test(line)),
          `${index}`
        );
      }
    });
  }
});

test("fails rather than show what it can't be sure of", async (t) => {
  for (const [reason, pages, message] of [
    ["there are no rinks", { ...SAVED, en: "<p>See you in winter</p>" }, /Can't find the rinks/],
    [
      "the cards are different",
      edit([/c-rubric-card /g, "card "], [/c-rubric-card /g, "card "]),
      /Can't find the rinks/,
    ],
    [
      "a status is missing",
      edit([/>(Open|Closed)</g, "><"], [/>(Ouverte|Fermée)</g, "><"]),
      /Can't read a rink/,
    ],
  ] as const) {
    await t.test(`when ${reason}`, async (t) => {
      usePages(t, pages);
      await assert.rejects(getDorvalRinks(), (error: Error) => {
        assert.match(error.message, message);
        assert.ok(!(error instanceof CityUnreachableError), "The city's site isn't down");
        return true;
      });
    });
  }

  await t.test("when the site has an error", async (t) => {
    t.mock.method(globalThis, "fetch", () => Promise.resolve(new Response("", { status: 503 })));
    await assert.rejects(getDorvalRinks(), CityUnreachableError);
  });
});
