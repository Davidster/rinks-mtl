import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { env } from "../../src/env.js";
import { geocodeAddresses } from "../../src/services/geocoding.js";
import { hideLogs, readGeocodingCache, useGeocodingCache } from "./fakeCity.js";

hideLogs();

const KNOWN = { address: "known", lat: 45.4, lng: -73.4 };

beforeEach(() => {
  env.GOOGLE_MAPS_BACKEND_API_KEY = "test-key";
  useGeocodingCache({ known: KNOWN });
});

/** Looks up addresses with a clock that goes as fast as it can, so that nothing really waits */
async function geocode(
  t: TestContext,
  addresses: readonly string[]
): Promise<{ readonly found: readonly string[]; readonly places: object; readonly ms: number }> {
  let ms = 0;
  let isDone = false;
  const lookup = geocodeAddresses(addresses).finally(() => (isDone = true));
  while (!isDone) {
    await nextTurn();
    t.mock.timers.tick(10);
    ms += 10;
  }
  const places = await lookup;
  return { found: [...places.keys()], places: Object.fromEntries(places), ms };
}

/** Replaces Google and the clock until the test ends */
function fakeGoogle(
  t: TestContext,
  answer: (url: URL, signal: AbortSignal | null) => Promise<Response>
): { readonly requests: readonly URL[]; readonly timeLimits: readonly number[] } {
  const requests: URL[] = [];
  const timeLimits: number[] = [];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    timeLimits.push(ms);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
  t.mock.method(globalThis, "fetch", (input: string, init?: RequestInit) => {
    const url = new URL(input);
    requests.push(url);
    return answer(url, init?.signal ?? null);
  });
  return { requests, timeLimits };
}

function found(lat = 45.5, lng = -73.5): Response {
  return Response.json({ status: "OK", results: [{ geometry: { location: { lat, lng } } }] });
}

/** Waits like a slow request does: stops with an error if it is aborted */
function wait(ms: number, signal: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new Error("Aborted"));
    });
  });
}

test("asks Google only about new addresses, and remembers them", async (t) => {
  const { requests } = fakeGoogle(t, () => Promise.resolve(found()));
  const rue = "10, rue de l'Église & Fils";
  const expected = { address: rue, lat: 45.5, lng: -73.5 };

  const { places } = await geocode(t, ["known", rue]);
  assert.deepEqual(places, { known: KNOWN, [rue]: expected });
  assert.deepEqual(readGeocodingCache(), { known: KNOWN, [rue]: expected });
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.searchParams.get("address"), `${rue}, Montreal, QC, Canada`);
  assert.equal(requests[0]?.searchParams.get("key"), "test-key");

  await geocode(t, ["known", rue]);
  assert.equal(requests.length, 1, "Doesn't ask again");
});

test("works without Google when every address is known", async (t) => {
  env.GOOGLE_MAPS_BACKEND_API_KEY = "";
  const { requests } = fakeGoogle(t, () => Promise.reject(new Error("Not reachable")));
  assert.deepEqual((await geocode(t, ["known"])).found, ["known"]);
  assert.equal(requests.length, 0);
});

test("still returns the known addresses when Google fails", async (t) => {
  const failures: Record<string, () => Promise<Response>> = {
    "the key is rejected": () =>
      Promise.resolve(Response.json({ status: "REQUEST_DENIED", results: [] })),
    "the address isn't found": () =>
      Promise.resolve(Response.json({ status: "ZERO_RESULTS", results: [] })),
    "the limit is reached": () => Promise.resolve(Response.json({ status: "OVER_QUERY_LIMIT" })),
    "Google has an error": () => Promise.resolve(new Response("", { status: 500 })),
    "the answer isn't JSON": () => Promise.resolve(new Response("<html>")),
    "Google can't be reached": () => Promise.reject(new TypeError("fetch failed")),
  };
  for (const [name, answer] of Object.entries(failures)) {
    await t.test(name, async (t) => {
      fakeGoogle(t, answer);
      assert.deepEqual((await geocode(t, ["known", "new"])).found, ["known"]);
      assert.deepEqual(readGeocodingCache(), { known: KNOWN }, "Doesn't remember the failure");
    });
  }

  await t.test("the key is missing", async (t) => {
    env.GOOGLE_MAPS_BACKEND_API_KEY = "";
    const { requests } = fakeGoogle(t, () => Promise.resolve(found()));
    assert.deepEqual((await geocode(t, ["known", "new"])).found, ["known"]);
    assert.equal(requests.length, 0);
  });
});

test("only asks again a day later about an address that Google can't find", async (t) => {
  let answer = () => Response.json({ status: "ZERO_RESULTS", results: [] });
  const { requests } = fakeGoogle(t, () => Promise.resolve(answer()));
  const start = Date.now();
  let now = start;
  t.mock.method(Date, "now", () => now);
  await geocode(t, ["known", "nowhere"]);
  assert.equal(requests.length, 1);
  now = start + 23 * 60 * 60 * 1000;
  assert.deepEqual((await geocode(t, ["known", "nowhere"])).found, ["known"]);
  assert.equal(requests.length, 1);
  now = start + 24 * 60 * 60 * 1000;
  answer = () => found();
  assert.deepEqual((await geocode(t, ["known", "nowhere"])).found, ["known", "nowhere"]);
  assert.equal(requests.length, 2);
});

test("one address that fails doesn't stop the others", async (t) => {
  fakeGoogle(t, (url) =>
    url.searchParams.get("address")?.startsWith("bad")
      ? Promise.reject(new TypeError("fetch failed"))
      : Promise.resolve(found())
  );
  assert.deepEqual((await geocode(t, ["new 1", "bad", "new 2"])).found, ["new 1", "new 2"]);
});

test("gives up after 3 seconds in total, and keeps what it found", async (t) => {
  // The first two take a second each, and then Google stops answering
  let count = 0;
  const { timeLimits } = fakeGoogle(t, async (_url, signal) => {
    count++;
    await wait(count <= 2 ? 1000 : 60_000, signal);
    return found();
  });
  const { found: foundAddresses, ms } = await geocode(t, ["known", "a", "b", "c", "d"]);
  assert.deepEqual(foundAddresses, ["known", "a", "b"]);
  assert.deepEqual(timeLimits, [3000], "One time limit for all of them");
  assert.ok(ms >= 3000 && ms < 3500, `Took ${ms} ms`);
  assert.equal(count, 3, "Doesn't start on the last one");
  assert.deepEqual(Object.keys(Object(readGeocodingCache())), ["a", "b", "known"]);
});

test("starts over if its file is broken", async (t) => {
  const { writeFileSync } = await import("node:fs");
  writeFileSync("rinks_geocoding.json", "{ broken");
  fakeGoogle(t, () => Promise.resolve(found()));
  // Not "new", which Google couldn't find in another test
  assert.deepEqual((await geocode(t, ["address"])).found, ["address"]);
});
