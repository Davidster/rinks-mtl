import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { CANDIAC_URLS, getCandiacRinks } from "../../src/parsers/candiacRinks.js";
import { CityUnreachableError } from "../../src/parsers/cityPage.js";
import {
  getCandiacPage,
  getLogsToCheck,
  hideLogs,
  ignoreRobotsTxt,
  setNow,
  useParkPositions,
} from "./fakeCity.js";

hideLogs();
ignoreRobotsTxt();
beforeEach(() => useParkPositions({}));

const SAVED = getCandiacPage();
const NOW = "2026-12-30T17:00:00Z";
const MAP_URL = "https://candiac.ca/api/v1/location/";

/**
 * Replaces Candiac's site until the test ends.
 * @param mapPlaces - What its map loads about parks, by their number. The others don't exist.
 * @returns The addresses requested so far
 */
function usePage(
  t: TestContext,
  page: string,
  mapPlaces: Readonly<Record<string, string>> = {}
): readonly string[] {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", (url: string) => {
    requests.push(url);
    const answer = url === CANDIAC_URLS.fr ? page : mapPlaces[url.replace(MAP_URL, "")];
    return Promise.resolve(
      new Response(answer ?? "", { status: answer === undefined ? 404 : 200 })
    );
  });
  return requests;
}

function edit(from: string | RegExp, to: string): string {
  const edited = SAVED.replace(from, to);
  assert.notEqual(edited, SAVED);
  return edited;
}

/** Makes the row of a new rink like the table's, before the others */
function withNewRow(location: string, mapId: string): string {
  return edit(
    "<tbody>",
    `<tbody><tr><td class="u-width-300"><a href="carte-interactive?id=${mapId}"><span>${location}</span></a></td><td>Ouvert</td><td>Bonne</td><td>1 Décembre 09:03</td></tr>`
  );
}

test("reads every rink in the saved table, but not the toboggan hills", async (t) => {
  setNow(t, NOW);
  const logs = getLogsToCheck(t);
  const requests = usePage(t, SAVED);
  const { en, fr } = await getCandiacRinks();
  assert.deepEqual(
    en.map(({ name, isOpen }) => [name, isOpen]),
    [
      ["Parc André-J.-Côté", false],
      ["Parc Champlain", false],
      ["Parc de Cherbourg", false],
      ["Parc de Deauville", false],
      ["Parc Haendel", true],
      ["Parc Montcalm", false],
    ]
  );
  assert.equal(en[0]?.pageName, "parc-andre-j-cote");
  assert.equal(new Set(en.map(({ pageName }) => pageName)).size, 6, "Addresses are unique");
  for (const { name, address, lat, lng } of en) {
    assert.ok(address, name);
    assert.ok(Math.abs((lat ?? 0) - 45.39) < 0.012, `${name} is in Candiac`);
    assert.ok(Math.abs((lng ?? 0) + 73.51) < 0.02, `${name} is in Candiac`);
  }
  // Only the words about the status and the ice are translated
  const withoutWords = (rinks: typeof en) =>
    rinks.map((rink) => ({ ...rink, iceStatus: "", iceCondition: "" }));
  assert.deepEqual(withoutWords(en), withoutWords(fr));
  assert.deepEqual(requests, [CANDIAC_URLS.fr], "Reads its page once, and not its map");
  assert.deepEqual(logs, []);
});

test("reads all the details of a rink, and only translates its simple words", async (t) => {
  setNow(t, NOW);
  usePage(t, SAVED);
  const { en, fr } = await getCandiacRinks();
  const both = {
    ...{ name: "Parc Haendel", type: "Patinoire réfrigérée couverte" },
    ...{ address: "33, rue de Fribourg", city: "Candiac", source: "candiac" },
    ...{ lastUpdatedRaw: "16 Décembre 09:03", lastUpdated: new Date("2026-12-16T14:03:00Z") },
    ...{ pageName: "parc-haendel", hyperlink: "https://candiac.ca/patinoires-et-glissades" },
    ...{ lat: 45.38478, lng: -73.51884, isOpen: true },
  };
  assert.deepEqual(en[4], { ...both, iceStatus: "Open", iceCondition: "Good" });
  assert.deepEqual(fr[4], { ...both, iceStatus: "Ouvert", iceCondition: "Bonne" });
  assert.deepEqual([en[1]?.iceStatus, fr[1]?.iceStatus], ["Closed", "Fermé"]);
  assert.equal(fr[1]?.iceCondition, undefined, "Every closed rink's is the same");
});

test("finds the year of an update, which the table doesn't say", async (t) => {
  for (const [now, updated, expected] of [
    [NOW, "16 Décembre 09:03", "2026-12-16T14:03:00.000Z"],
    ["2027-01-02T17:00:00Z", "16 Décembre 09:03", "2026-12-16T14:03:00.000Z"],
    ["2027-01-02T17:00:00Z", "1er Janvier 18:30", "2027-01-01T23:30:00.000Z"],
    [NOW, "30 Mars 08:05", "2026-03-30T12:05:00.000Z"],
    [NOW, "hier", undefined],
  ] as const) {
    t.mock.reset();
    t.mock.timers.reset();
    setNow(t, now);
    usePage(t, SAVED.replace("16 Décembre 09:03", updated));
    const { fr } = await getCandiacRinks();
    assert.equal(fr[4]?.lastUpdated?.toISOString(), expected, `${updated} on ${now}`);
    assert.equal(fr[4]?.lastUpdatedRaw, updated);
  }
});

test("logs new words, which aren't translated, and new statuses count as closed", async (t) => {
  for (const [status, condition, isOpen, english, log] of [
    ["Ouverte", "Mauvaise", true, "Poor", null],
    ["Ouvert", "Glace molle", true, "Glace molle", /new condition.*"Glace molle"/],
    ["Ouvert", "", true, undefined, null],
    ["Réservé", "Bonne", false, undefined, /new status.*"Réservé"/],
  ] as const) {
    const logs = getLogsToCheck(t);
    usePage(t, edit(/Ouvert(\s*<\/td>\s*<td[^>]*>\s*)Bonne/, `${status}$1${condition}`));
    const { en } = await getCandiacRinks();
    assert.equal(en[4]?.isOpen, isOpen, status);
    assert.equal(en[4].iceCondition, english);
    assert.equal(logs.length, log ? 1 : 0, status);
    assert.match(logs[0] ?? "", log ?? /^$/);
  }
});

test("a new park is where the city's map has it, until someone checks it", async (t) => {
  const page = withNewRow("Parc Jason", "130");
  const place = `{"place":{"id":"130","name":"Parc Jason","position":{"lat":45.39422000000000000,"lng":-73.52951000000000000},"type":"marker"}}`;
  const position = { lat: 45.39422, lng: -73.52951 };

  let logs = getLogsToCheck(t);
  const requests = usePage(t, page, { "130": place });
  const { en: newEn, fr: newFr } = await getCandiacRinks();
  for (const rink of [newEn[0], newFr[0]]) {
    assert.deepEqual({ lat: rink?.lat, lng: rink?.lng }, position);
    assert.deepEqual([rink?.name, rink?.type, rink?.address], ["Parc Jason", "Patinoire", ""]);
    assert.equal(rink?.pageName, "parc-jason");
  }
  assert.equal(requests.length, 2);
  assert.equal(logs.length, 1);
  assert.match(logs[0] ?? "", /where the city says: "Parc Jason" .*\/130$/);

  useParkPositions({ [`${MAP_URL}130`]: { ...position, checked: "2027-01-05" } });
  logs = getLogsToCheck(t);
  await getCandiacRinks();
  assert.deepEqual(logs, []);

  useParkPositions({});
  logs = getLogsToCheck(t);
  usePage(t, page);
  const { fr } = await getCandiacRinks();
  assert.equal(fr.length, 7);
  assert.equal(fr[0]?.lat, undefined, "Only in the list");
  assert.match(logs[0] ?? "", /not on the map/);
});

test("a new rink in a park that we know shares its dot", async (t) => {
  const logs = getLogsToCheck(t);
  const requests = usePage(t, withNewRow("Parc Haendel (anneau)", "122"));
  const { en } = await getCandiacRinks();
  assert.deepEqual([en[0]?.lat, en[0]?.lng], [en[5]?.lat, en[5]?.lng]);
  assert.equal(en[0]?.name, "Parc Haendel (anneau)");
  assert.equal(requests.length, 1);
  assert.match(logs[0] ?? "", /with Parc Haendel/);
});

test("fails rather than show what it can't be sure of", async (t) => {
  for (const [reason, page, message] of [
    ["it has other columns", edit("Condition<", "Surface<"), /Can't find the table/],
    ["there is no table", "<p>À l'hiver prochain</p>", /Can't find the table/],
    ["it is empty", edit(/<tbody>[^]*?<\/tbody>/, "<tbody></tbody>"), /Can't find the table/],
    ["a status is missing", edit("Ouvert", ""), /Can't read a row/],
    ["a date is missing", edit("16 Décembre 09:03", ""), /Can't read a row/],
  ] as const) {
    await t.test(`when ${reason}`, async (t) => {
      usePage(t, page);
      await assert.rejects(getCandiacRinks(), (error: Error) => {
        assert.match(error.message, message);
        assert.ok(!(error instanceof CityUnreachableError), "The city's site isn't down");
        return true;
      });
    });
  }

  await t.test("when the site has an error", async (t) => {
    t.mock.method(globalThis, "fetch", () => Promise.resolve(new Response("", { status: 503 })));
    await assert.rejects(getCandiacRinks(), CityUnreachableError);
  });
});
