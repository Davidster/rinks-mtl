import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  CARIGNAN_LIST_URL,
  CARIGNAN_MAP_URL,
  CARIGNAN_URLS,
  getCarignanRinks,
} from "../../src/parsers/carignanRinks.js";
import { CityUnreachableError } from "../../src/parsers/cityPage.js";
import { getCarignanList, getLogsToCheck, hideLogs, ignoreRobotsTxt } from "./fakeCity.js";

hideLogs();
ignoreRobotsTxt();

const SAVED = getCarignanList();

/**
 * Replaces Carignan's site until the test ends.
 * @param map - The HTML of its interactive map, or null if that is down
 * @returns The addresses requested so far
 */
function useList(t: TestContext, list: string, map: string | null = null): readonly string[] {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", (url: string) => {
    requests.push(url);
    const answer = { [CARIGNAN_LIST_URL]: list, [CARIGNAN_MAP_URL]: map }[url] ?? null;
    return Promise.resolve(new Response(answer, { status: answer === null ? 503 : 200 }));
  });
  return requests;
}

function edit(from: string | RegExp, to: string): string {
  const edited = SAVED.replace(from, to);
  assert.notEqual(edited, SAVED);
  return edited;
}

test("reads every rink in the saved list, but not the snow removal", async (t) => {
  assert.ok(SAVED.includes('"type_installation":"deneigement"'));
  const logs = getLogsToCheck(t);
  const requests = useList(t, SAVED);
  const { en, fr } = await getCarignanRinks();
  assert.deepEqual(
    en.map(({ name, isOpen }) => [name, isOpen]),
    [
      ["Parc du Centre-multifonctionnel", true],
      ["Parc du Domaine", false],
      ["Parc Forget", false],
      ["Parc Henriette", false],
      ["Parc Genest", false],
    ]
  );
  assert.equal(new Set(en.map(({ pageName }) => pageName)).size, 5, "Addresses are unique");
  for (const { name, address, lat, lng } of en) {
    assert.ok(address, name);
    assert.ok(Math.abs((lat ?? 0) - 45.4575) < 0.025, `${name} is in Carignan`);
    assert.ok(Math.abs((lng ?? 0) + 73.326) < 0.05, `${name} is in Carignan`);
  }
  const withoutStatus = (rinks: typeof en) => rinks.map((rink) => ({ ...rink, iceStatus: "" }));
  assert.deepEqual(withoutStatus(en), withoutStatus(fr), "Only the status is translated");
  assert.deepEqual(requests, [CARIGNAN_LIST_URL], "Reads its list once, and not its map");
  assert.deepEqual(logs, []);
});

test("reads all the details of a rink, which has no date", async (t) => {
  useList(t, SAVED);
  const { en, fr } = await getCarignanRinks();
  const both = {
    ...{ name: "Parc du Centre-multifonctionnel", type: "Patinoire couverte et réfrigérée" },
    ...{ address: "1559, rue de l'École", city: "Carignan", source: "carignan" },
    ...{ lastUpdatedRaw: "", lastUpdated: null, isOpen: true },
    ...{ pageName: "parc-du-centre-multifonctionnel", hyperlink: CARIGNAN_URLS.fr },
    ...{ lat: 45.46152, lng: -73.342219 },
  };
  assert.deepEqual(en[0], { ...both, iceStatus: "Open" });
  assert.deepEqual(fr[0], { ...both, iceStatus: "Ouvert" });
  assert.deepEqual([en[1]?.iceStatus, fr[1]?.iceStatus], ["Closed", "Fermé"]);
});

test("a rink that isn't open or closed counts as closed, and says why", async (t) => {
  for (const [status, isOpen, french, english, log] of [
    ["Ouverte", true, undefined, undefined, null],
    ["Fermée", false, undefined, undefined, null],
    ["Réparation", false, "Réparation", "Under repair", null],
    ["Glace molle", false, "Glace molle", "Glace molle", /new status.*"Glace molle"/],
  ] as const) {
    const logs = getLogsToCheck(t);
    useList(t, edit('"Ouvert"', JSON.stringify(status)));
    const { en, fr } = await getCarignanRinks();
    assert.equal(fr[0]?.isOpen, isOpen, status);
    assert.deepEqual([fr[0].iceCondition, en[0]?.iceCondition], [french, english]);
    assert.equal(logs.length, log ? 1 : 0, status);
    assert.match(logs[0] ?? "", log ?? /^$/);
  }
});

test("a new park is where the city's map has it, until someone adds it", async (t) => {
  const list = edit("Patinoire du parc Forget", "Patinoire du parc \\u00c9tienne-Provost");
  // Like in the city's page, where paths and borders have no position
  const makeMap = (title: string) => `<script>const actMapData = [
    { "title": "${title}", "id": "lieu-1", "address": null, "latitude": null, "longitude": null, "geojson": "{}" },
    { "title": "Parc Forget", "id": "lieu-2", "excerpt": "", "latitude": 45.4429521, "longitude": -73.3459828 },
    { "title": "${title}", "id": "lieu-3", "excerpt": "", "latitude": 45.4450888,
      "longitude": -73.3371546, "telephone": "" }
  ];</script>`;
  for (const [reason, map, position] of [
    ["it is there", makeMap("Parc \\u00c9tienne-Provost"), [45.4450888, -73.3371546]],
    ["it isn't there", makeMap("Parc Autre"), [undefined, undefined]],
    ["the map is down", null, [undefined, undefined]],
  ] as const) {
    await t.test(`when ${reason}`, async (t) => {
      const logs = getLogsToCheck(t);
      useList(t, list, map);
      const { en, fr } = await getCarignanRinks();
      assert.equal(fr.length, 5);
      for (const rink of [en[2], fr[2]]) {
        assert.equal(rink?.name, "Patinoire du parc Étienne-Provost", "The city's words");
        assert.equal(rink.address, "Rues Marie-Dubois / Pierre-Hudon");
        assert.equal(rink.pageName, "patinoire-du-parc-etienne-provost");
        assert.deepEqual([rink.lat, rink.lng], position);
      }
      assert.equal(logs.length, 1);
      assert.match(logs[0] ?? "", position[0] ? /where the city's map says/ : /not on the map/);
    });
  }
});

test("fails rather than show what it can't be sure of", async (t) => {
  for (const [reason, list, message] of [
    ["it is empty", "[]", /Can't find the rinks/],
    ["it has no rinks", edit(/"patinoire"/g, '"piscine"'), /Can't find the rinks/],
    ["it is something else", '{"code":"rest_no_route"}', /Can't find the rinks/],
    ["it is a web page", "<!DOCTYPE html><p>Maintenance</p>", /JSON/],
    ["a status is missing", edit('"etat":"Ouvert"', '"etat":null'), /Can't read a rink/],
    ["a name is missing", edit('"titre":"Patinoire du parc Forget",', ""), /Can't read a rink/],
  ] as const) {
    await t.test(`when ${reason}`, async (t) => {
      useList(t, list);
      await assert.rejects(getCarignanRinks(), (error: Error) => {
        assert.match(error.message, message);
        assert.ok(!(error instanceof CityUnreachableError), "The city's site isn't down");
        return true;
      });
    });
  }

  await t.test("when the site has an error", async (t) => {
    t.mock.method(globalThis, "fetch", () => Promise.resolve(new Response("", { status: 503 })));
    await assert.rejects(getCarignanRinks(), CityUnreachableError);
  });
});
