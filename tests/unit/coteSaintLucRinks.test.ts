import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { CityUnreachableError } from "../../src/parsers/cityPage.js";
import { COTE_SAINT_LUC_URLS, getCoteSaintLucRinks } from "../../src/parsers/coteSaintLucRinks.js";
import {
  getCoteSaintLucTable,
  getLogsToCheck,
  hideLogs,
  ignoreRobotsTxt,
  useParkPositions,
} from "./fakeCity.js";

hideLogs();
ignoreRobotsTxt();
useParkPositions({});

const SAVED = { en: getCoteSaintLucTable("en"), fr: getCoteSaintLucTable("fr") };

/**
 * Replaces Côte-Saint-Luc's site until the test ends.
 * @param parkPages - Its pages about parks, by their address. The others don't exist.
 */
function usePages(
  t: TestContext,
  pages: typeof SAVED,
  parkPages: Readonly<Record<string, string>> = {}
): void {
  const { en, fr } = COTE_SAINT_LUC_URLS;
  const answers: Readonly<Record<string, string>> = {
    ...parkPages,
    [en]: pages.en,
    [fr]: pages.fr,
  };
  t.mock.method(globalThis, "fetch", (input: string) => {
    const page = answers[input];
    return Promise.resolve(new Response(page ?? "", { status: page === undefined ? 404 : 200 }));
  });
}

/** Changes the saved pages, which has to change both */
function edit(from: string | RegExp, to: string): typeof SAVED {
  const edited = { en: SAVED.en.replace(from, to), fr: SAVED.fr.replace(from, to) };
  assert.ok(edited.en !== SAVED.en && edited.fr !== SAVED.fr);
  return edited;
}

test("reads every rink in the saved table, but not the toboggan hill", async (t) => {
  const logs = getLogsToCheck(t);
  usePages(t, SAVED);
  const { en, fr } = await getCoteSaintLucRinks();
  assert.deepEqual(
    en.map(({ name, isOpen }) => [name, isOpen]),
    [
      ["Trudeau Park: Annex", true],
      ["Trudeau Park: Centennial Lake", false],
      ["Irving Singerman Park", false],
      ["Richard Schwartz Park", false],
      ["Rembrandt Park", false],
      ["Kirwan Park", false],
    ]
  );
  const summarize = (rinks: typeof en) =>
    rinks.map(({ lat, lng, isOpen, lastUpdated }) => ({ lat, lng, isOpen, lastUpdated }));
  assert.deepEqual(summarize(en), summarize(fr));
  for (const rinks of [en, fr]) {
    for (const { name, address, lat, lng } of rinks) {
      assert.ok(address, name);
      assert.ok(Math.abs((lat ?? 0) - 45.467) < 0.012, `${name} is in Côte-Saint-Luc`);
      assert.ok(Math.abs((lng ?? 0) + 73.665) < 0.015, `${name} is in Côte-Saint-Luc`);
    }
    assert.equal(new Set(rinks.map(({ pageName }) => pageName)).size, 6, "Addresses are unique");
  }
  assert.deepEqual(logs, []);
});

test("reads all the details of a rink", async (t) => {
  usePages(t, SAVED);
  const { en, fr } = await getCoteSaintLucRinks();
  const both = {
    ...{ lastUpdatedRaw: "29/12/2026", lastUpdated: new Date("2026-12-29T05:00:00Z") },
    ...{ city: "Côte-Saint-Luc", source: "cote-saint-luc", lat: 45.47372, lng: -73.67058 },
    isOpen: true,
  };
  assert.deepEqual(en[0], {
    ...both,
    ...{ type: "Rinks with boards", iceStatus: "Good", iceCondition: "Good" },
    ...{ name: "Trudeau Park: Annex", address: "6985 Mackle Road" },
    hyperlink: "https://cotesaintluc.org/en/place/annex/",
    pageName: "trudeau-park-annex",
  });
  assert.deepEqual(fr[0], {
    ...both,
    ...{ type: "Patinoires avec bandes", iceStatus: "Bon", iceCondition: "Bon" },
    ...{ name: "Parc Trudeau : Annexe", address: "6985, chemin Mackle" },
    hyperlink: "https://cotesaintluc.org/fr/lieu/annexe/",
    pageName: "parc-trudeau-annexe",
  });
  assert.equal(en[1]?.iceStatus, "Closed");
  assert.equal(en[1].iceCondition, undefined, "Closed isn't about the ice");
});

test("links to the city's page about each park, in the right language", async (t) => {
  usePages(t, SAVED);
  const rinks = await getCoteSaintLucRinks();
  for (const lang of ["en", "fr"] as const) {
    const links = rinks[lang].map(({ hyperlink }) => hyperlink);
    assert.equal(new Set(links).size, 6, "Every park has its own");
    // The lists under the table link to all of them except Trudeau Park's, which has the lake
    const listed = links.filter((link) => SAVED[lang].includes(`href="${link}"`));
    assert.equal(listed.length, 5, links.join(", "));
  }
});

test("uses the page with the latest date, since the site can answer with an old copy", async (t) => {
  assert.ok(SAVED.en.includes("25/12/2026") && SAVED.fr.includes("29/12/2026"));
  const closed = SAVED.en.replace("Bon / Good", "Fermé / Closed");
  for (const [en, fr, updated, isOpen] of [
    [closed, SAVED.fr, "2026-12-29", true],
    [closed.replace("25/12/2026", "02/01/2027"), SAVED.fr, "2027-01-02", false],
    [closed.replace("25/12/2026", "today"), SAVED.fr, "2026-12-29", true],
  ] as const) {
    usePages(t, { en, fr });
    const rinks = await getCoteSaintLucRinks();
    for (const [first] of [rinks.en, rinks.fr]) {
      assert.equal(first?.lastUpdated?.toISOString().slice(0, 10), updated);
      assert.equal(first?.isOpen, isOpen);
    }
  }
});

test("a status that it doesn't know counts as closed, and is logged", async (t) => {
  for (const [status, isOpen, isLogged] of [
    ["Bon / Good", true, false],
    ["Bon", true, false],
    ["Fermé / Closed", false, false],
    ["Moyen / Fair", false, true],
    ["Bon / Closed", false, true],
  ] as const) {
    const logs = getLogsToCheck(t);
    usePages(t, status === "Bon / Good" ? SAVED : edit("Bon / Good", status));
    const { en } = await getCoteSaintLucRinks();
    assert.equal(en[0]?.isOpen, isOpen, status);
    assert.equal(logs.length, isLogged ? 1 : 0, status);
    assert.ok(logs.every((line) => line.includes(`"${status}"`)));
  }
  const { en, fr } = await getCoteSaintLucRinks();
  assert.deepEqual(
    [en[0]?.iceCondition, fr[0]?.iceCondition],
    ["Closed", "Bon"],
    "The city's words"
  );
});

test("a new park is where the city says, until someone checks it", async (t) => {
  const link = "https://cotesaintluc.org/fr/lieu/parc-toe-blake/";
  const pages = edit("Parc Kirwan Park", "Parc Toe Blake Park");
  const withLink = {
    ...pages,
    fr: pages.fr.replace(
      /<a href="[^"]*parc-kirwan\/"([^>]*)>[^<]*/,
      `<a href="${link}"$1>Parc Toe Blake`
    ),
  };
  const parkPage = `45.4556, -73.6632 <meta itemprop="latitude" content="45.4556">
						<meta itemprop="longitude" content="-73.6632">`;

  useParkPositions({});
  let logs = getLogsToCheck(t);
  usePages(t, withLink, { [link]: parkPage });
  const { en, fr } = await getCoteSaintLucRinks();
  for (const rink of [en.at(-1), fr.at(-1)]) {
    assert.equal(rink?.name, "Parc Toe Blake Park", "The table's words");
    assert.deepEqual([rink.lat, rink.lng, rink.pageName], [45.4556, -73.6632, "parc-toe-blake"]);
    assert.equal(rink.address, "");
    assert.equal(rink.hyperlink, link, "Only the French page has a link so far");
  }
  assert.deepEqual([en.at(-1)?.type, fr.at(-1)?.type], ["Ice rink", "Patinoire"]);
  assert.equal(logs.length, 1);
  assert.match(logs[0] ?? "", /where the city says/);

  useParkPositions({ [link]: { lat: 45.4556, lng: -73.6632, checked: "2027-01-05" } });
  logs = getLogsToCheck(t);
  await getCoteSaintLucRinks();
  assert.deepEqual(logs, []);

  const enLink = "https://cotesaintluc.org/en/place/toe-blake-park/";
  const enList = `<a href="${enLink}">Toe Blake Park</a>`;
  usePages(t, { ...withLink, en: withLink.en + enList }, { [link]: parkPage, [enLink]: parkPage });
  const both = await getCoteSaintLucRinks();
  assert.deepEqual(
    [both.en.at(-1), both.fr.at(-1)].map((rink) => [rink?.hyperlink, rink?.pageName]),
    [
      [enLink, "toe-blake-park"],
      [link, "parc-toe-blake"],
    ]
  );

  // The table has no links, so the city may not say where it is
  logs = getLogsToCheck(t);
  usePages(t, pages);
  const { en: unlinked } = await getCoteSaintLucRinks();
  assert.equal(unlinked.length, 6);
  assert.equal(unlinked.at(-1)?.lat, undefined);
  assert.equal(unlinked.at(-1)?.hyperlink, COTE_SAINT_LUC_URLS.en, "The page about all the rinks");
  assert.match(logs[0] ?? "", /not on the map/);
});

test("fails rather than show what it can't be sure of", async (t) => {
  for (const [reason, pages, message] of [
    ["it has other columns", edit("Status<", "Hours<"), /Can't read .* table/],
    ["there is no table", { en: "<p>See you in winter</p>", fr: SAVED.fr }, /Can't read .* table/],
    ["it has no date", edit(/\d\d\/12\/2026/, ""), /Can't read .* table/],
    ["a status is missing", edit("Bon / Good", ""), /Can't read a row/],
  ] as const) {
    await t.test(`when ${reason}`, async (t) => {
      usePages(t, pages);
      await assert.rejects(getCoteSaintLucRinks(), (error: Error) => {
        assert.match(error.message, message);
        assert.ok(!(error instanceof CityUnreachableError), "The city's site isn't down");
        return true;
      });
    });
  }

  await t.test("when the site has an error", async (t) => {
    t.mock.method(globalThis, "fetch", () => Promise.resolve(new Response("", { status: 503 })));
    await assert.rejects(getCoteSaintLucRinks(), CityUnreachableError);
  });
});
