import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { beforeEach, test, type TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import savedRinks from "../data/rinks.json" with { type: "json" };
import { getPositions, getRinksWithPositions } from "../../src/services/parkPositions.js";
import {
  fakeCity,
  getLogsToCheck,
  hideLogs,
  ignoreRobotsTxt,
  readParkPositions,
  rinkHtml,
  useParkPositions,
} from "./fakeCity.js";

hideLogs();
ignoreRobotsTxt();

const KNOWN = { lat: 45.4, lng: -73.6 };
const FOUND = { lat: 45.514616640037, lng: -73.662757276475 };

beforeEach(() => useParkPositions({ known: KNOWN }));

/** Makes a page about a park like the city's */
function parkPage({ lat, lng }: { readonly lat: number; readonly lng: number } = FOUND): Response {
  return new Response(
    `<html><script type="application/ld+json">{"@context":"https://schema.org","address":{"streetAddress":"3215 Boulevard LaSalle"},"geo":{"@type":"GeoCoordinates","latitude":${lat},"longitude":${lng}},"telephone":"5148556115"}</script></html>`
  );
}

/** Replaces the city's pages about parks, and the clock, until the test ends */
function fakePages(
  t: TestContext,
  answer: (url: string, signal: AbortSignal | null) => Promise<Response>
): readonly string[] {
  const requests: string[] = [];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
  t.mock.method(globalThis, "fetch", (url: string, init?: RequestInit) => {
    requests.push(url);
    return answer(url, init?.signal ?? null);
  });
  return requests;
}

test("only reads the pages of new parks, once, and remembers where they are", async (t) => {
  const requests = fakePages(t, () => Promise.resolve(parkPage()));
  const expected = { known: KNOWN, new: FOUND };
  assert.deepEqual(await getPositions(["known", "new", "new"]), expected);
  assert.deepEqual(readParkPositions(), expected);
  assert.deepEqual(await getPositions(["known", "new"]), expected);
  assert.deepEqual(requests, ["new"]);
});

test("leaves out parks that it can't find, and tries them again the next time", async (t) => {
  const failures: Record<string, () => Promise<Response>> = {
    "the page is gone": () => Promise.resolve(new Response("", { status: 404 })),
    "the page has no coordinates": () => Promise.resolve(new Response("<html></html>")),
    "the coordinates are nonsense": () => Promise.resolve(parkPage({ lat: 0, lng: 0 })),
    "the city's site can't be reached": () => Promise.reject(new TypeError("fetch failed")),
  };
  for (const [name, answer] of Object.entries(failures)) {
    await t.test(name, async (t) => {
      let isBroken = true;
      fakePages(t, (url) => (url === "bad" && isBroken ? answer() : Promise.resolve(parkPage())));
      const others = { known: KNOWN, good: FOUND };
      assert.deepEqual(await getPositions(["known", "bad", "good"]), others);
      assert.deepEqual(readParkPositions(), others);
      isBroken = false;
      assert.deepEqual(await getPositions(["bad"]), { ...others, bad: FOUND });
    });
  }
});

test("gives up after 3 seconds, and keeps what it found", async (t) => {
  const requests = fakePages(t, (url, signal) =>
    url === "slow"
      ? new Promise((_resolve, reject) =>
          signal?.addEventListener("abort", () => reject(new Error("Aborted")))
        )
      : Promise.resolve(parkPage())
  );
  let isDone = false;
  const urls = ["a", "slow", "b", "c", "d", "too late"];
  const lookup = getPositions(urls).finally(() => (isDone = true));
  let ms = 0;
  while (!isDone) {
    await nextTurn();
    t.mock.timers.tick(10);
    ms += 10;
  }
  assert.deepEqual(Object.keys(await lookup).sort(), ["a", "b", "c", "d", "known"]);
  assert.ok(ms >= 3000 && ms < 3500, `Took ${ms} ms`);
  assert.ok(!requests.includes("too late"));
});

test("starts over if its file is broken", async (t) => {
  writeFileSync("park_positions.json", "{ broken");
  fakePages(t, () => Promise.resolve(parkPage()));
  assert.deepEqual(await getPositions(["new"]), { new: FOUND });
});

test("logs Montreal's new parks until someone checks where they are", async (t) => {
  const url = "https://montreal.ca/lieux/parc-test";
  const listing = [rinkHtml(), rinkHtml({ type: "Patinoire paysagée" })];
  const page = await parkPage().text();
  for (const [positions, pages, expected] of [
    [{}, { [url]: page }, /new place, which is where the city says: Parc Test .*parc-test$/],
    [{ [url]: FOUND }, {}, /where the city says/],
    [{}, {}, /not on the map: Parc Test/],
    [{ [url]: { ...FOUND, checked: "2026-12-30" } }, {}, null],
  ] as const) {
    t.mock.reset();
    const logs = getLogsToCheck(t);
    useParkPositions(positions);
    fakeCity(t, { en: [], fr: listing }, pages);
    await getRinksWithPositions();
    assert.equal(logs.length, expected === null ? 0 : 1, "Once per park");
    if (expected) {
      assert.match(logs[0] ?? "", expected);
    }
  }
});

test("every rink is at the same place in both languages", () => {
  const getPlaces = (rinks: readonly { readonly lat: number; readonly lng: number }[]) =>
    rinks.map(({ lat, lng }) => `${lat},${lng}`).sort();
  assert.deepEqual(getPlaces(savedRinks.en), getPlaces(savedRinks.fr));
});

test("a park and its refrigerated rink share a dot, even with a page each", () => {
  const rinks = savedRinks.fr.filter(({ name }) => /François-Perrault/.test(name));
  assert.equal(new Set(rinks.map(({ name }) => name)).size, 2);
  assert.equal(new Set(rinks.map(({ lat, lng }) => `${lat},${lng}`)).size, 1);
});
