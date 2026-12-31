import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { CityUnreachableError } from "../../src/parsers/cityPage.js";
import { DORVAL_URLS, getDorvalRinks } from "../../src/parsers/dorvalRinks.js";
import { getDorvalPage, getLogsToCheck, hideLogs } from "./fakeCity.js";

hideLogs();

const SAVED = { en: getDorvalPage("en"), fr: getDorvalPage("fr") };

/** Replaces Dorval's site until the test ends */
function usePages(t: TestContext, pages: typeof SAVED): void {
  t.mock.method(globalThis, "fetch", (input: string) =>
    Promise.resolve(new Response(input === DORVAL_URLS.en ? pages.en : pages.fr))
  );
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
    ...{ city: "Dorval", source: "dorval", lat: 45.4444, lng: -73.7668 },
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

test("a new place is only in the list, with the city's title, until someone adds it", async (t) => {
  const logs = getLogsToCheck(t);
  const anchor = "outdoor-ice-rink-stream-avenue";
  usePages(t, { ...SAVED, en: SAVED.en.replace(`"accordion-${anchor}"`, '"accordion-new-rink"') });
  const { en } = await getDorvalRinks();
  assert.equal(en.length, 6);
  const { name, type, address, lat, hyperlink } = en[2] ?? {};
  assert.deepEqual(
    [name, type, address, lat, hyperlink],
    [
      ...["Courtland Park Outdoor Ice rink", "Courtland Park Outdoor Ice rink", "", undefined],
      `${DORVAL_URLS.en}#new-rink`,
    ]
  );
  assert.equal(logs.length, 1);
  assert.match(logs[0] ?? "", /new place, which is not on the map: "Courtland Park/);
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
