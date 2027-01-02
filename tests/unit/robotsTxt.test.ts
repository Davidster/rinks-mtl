import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  CityUnreachableError,
  fetchCityPage,
  fetchRinksPage,
  NotAllowedError,
} from "../../src/parsers/cityPage.js";
import { parseRobotsTxt } from "../../src/parsers/robotsTxt.js";
import { createRinkStore } from "../../src/services/rinkStore.js";
import { getLogsToCheck, getRobotsTxt, hideLogs } from "./fakeCity.js";

hideLogs();

const HOUR_MS = 60 * 60 * 1000;
const START = new Date("2027-01-01T12:00:00Z");

/** Gets which of these paths a robots.txt lets us read */
function getAllowed(text: string, paths: readonly string[]): readonly string[] {
  const robotsTxt = parseRobotsTxt(text, "Patinou");
  return paths.filter((path) => robotsTxt.isAllowed(`https://example.com${path}`));
}

test("the cities allow every kind of page that we read", () => {
  const pages = [
    "https://montreal.ca/conditions-des-patinoires-exterieures?page=2",
    "https://montreal.ca/en/outdoor-skating-rinks-conditions?page=12",
    "https://montreal.ca/lieux/parc-jarry",
    "https://montreal.ca/en/places/parc-jarry",
    "https://www.pointe-claire.ca/en/culture-sports-and-recreation/parks-and-outdoor-facilities/outdoor-rinks",
    "https://www.pointe-claire.ca/en/_dynamic_include_118",
    "https://cotesaintluc.org/en/parks-and-facilities/winter-sites/",
    "https://cotesaintluc.org/fr/lieu/parc-kirwan/",
    "https://www.ville.dorval.qc.ca/en/leisure-and-culture/sport-and-leisure-activities/winter-facilities-conditions",
    "https://www.ville.dorval.qc.ca/api/v1/pois",
    "https://candiac.ca/patinoires-et-glissades",
    "https://candiac.ca/api/v1/location/122",
    "https://www.carignan.quebec/wp-json/wp/v2/installation?per_page=100",
    "https://www.carignan.quebec/ma-ville/informations/carte-interactive/",
  ];
  for (const url of pages) {
    const robotsTxt = parseRobotsTxt(getRobotsTxt(new URL(url).hostname), "Patinou");
    assert.ok(robotsTxt.isAllowed(url), url);
    assert.equal(robotsTxt.crawlDelay, null);
  }
});

test("finds what the cities' files forbid", () => {
  const montreal = getRobotsTxt("montreal.ca");
  assert.deepEqual(
    getAllowed(montreal, [
      "/recherche?q=parc",
      "/recherche",
      "/lieux?a=1&mtl_b=2",
      "/alertes/neige",
    ]),
    ["/recherche"]
  );
  // Its rules for every bot are in two places, with those for other bots between them
  assert.deepEqual(getAllowed(getRobotsTxt("candiac.ca"), ["/admin", "/parcs"]), ["/parcs"]);
  const longueuil = getRobotsTxt("www.longueuil.quebec");
  assert.deepEqual(getAllowed(longueuil, ["/core/a.css", "/core/a.php", "/fr/patinoires"]), [
    "/core/a.css",
    "/fr/patinoires",
  ]);
});

test("follows the rules that name us, instead of those for every bot", () => {
  const all = "User-agent: *\nDisallow: /\n";
  assert.deepEqual(getAllowed(all, ["/", "/a"]), []);
  assert.deepEqual(getAllowed(`${all}User-agent: patinou/1.0\nDisallow: /b`, ["/a", "/b"]), ["/a"]);
  assert.deepEqual(getAllowed("User-agent: PatinouBot\nDisallow: /", ["/a"]), ["/a"]);
  // Names in a row share their rules, also with something else between them
  const shared = "User-agent: Other\n\nSitemap: /x\nUSER-AGENT : Patinou # us\nDisallow: /a";
  assert.deepEqual(getAllowed(shared, ["/a", "/b"]), ["/b"]);
});

test("the longest rule that matches decides", () => {
  const rules = (...lines: readonly string[]) => ["User-agent: *", ...lines].join("\r\n");
  const paths = ["/a", "/a/b", "/a/b/c.pdf", "/a/b/c.pdf?d"];
  assert.deepEqual(getAllowed(rules("Disallow: /a/", "Allow: /a/b"), paths), paths);
  assert.deepEqual(getAllowed(rules("Allow: /a", "Disallow: /*.pdf$"), paths), [
    "/a",
    "/a/b",
    "/a/b/c.pdf?d",
  ]);
  assert.deepEqual(getAllowed(rules("Disallow: /a", "Allow: /a"), paths), paths, "A tie");
  assert.deepEqual(getAllowed(rules("Disallow:"), paths), paths, "Forbids nothing");
  assert.deepEqual(getAllowed(rules("Disallow: /été", "Disallow: /%C3%A0"), ["/été", "/à", "/e"]), [
    "/e",
  ]);
  assert.deepEqual(getAllowed("", paths), paths);
});

/** Replaces the clock and a city's site until the test ends. Its robots.txt can change. */
function fakeSite(
  t: TestContext,
  site: { robotsTxt: () => Response }
): { readonly requests: readonly string[] } {
  const requests: string[] = [];
  t.mock.timers.enable({ apis: ["Date"], now: START });
  t.mock.method(globalThis, "fetch", (input: string, init?: RequestInit) => {
    assert.match(new Headers(init?.headers).get("User-Agent") ?? "", /^Patinou /);
    const { pathname } = new URL(input);
    requests.push(pathname);
    return Promise.resolve(pathname === "/robots.txt" ? site.robotsTxt() : new Response("Page"));
  });
  return { requests };
}

test("reads robots.txt first, and again after a day", async (t) => {
  const { requests } = fakeSite(t, {
    robotsTxt: () => new Response("User-agent: *\nDisallow: /b"),
  });
  const read = (path: string) => fetchRinksPage(`https://daily.example${path}`);
  await Promise.all([read("/a"), read("/c")]);
  assert.deepEqual(requests, ["/robots.txt", "/a", "/c"]);
  t.mock.timers.tick(23 * HOUR_MS);
  await read("/a");
  assert.equal(requests.length, 4);
  t.mock.timers.tick(HOUR_MS);
  await read("/a");
  assert.deepEqual(requests.slice(4), ["/robots.txt", "/a"]);
});

test("doesn't read a page that the city forbids, or say that its site is down", async (t) => {
  const logs = getLogsToCheck(t);
  const { requests } = fakeSite(t, {
    robotsTxt: () =>
      new Response("User-agent: *\nDisallow: /", { headers: { Server: "Firewall" } }),
  });
  const url = "https://forbidden.example/rinks";
  await assert.rejects(fetchRinksPage(url), NotAllowedError);
  assert.deepEqual(requests, ["/robots.txt"]);
  assert.equal(logs.length, 1);
  assert.match(logs[0] ?? "", /forbidden\.example\/robots\.txt doesn't let us read .*\/rinks/);
  // To find out why, since a site can answer our server differently than it answers others
  assert.match(logs[0] ?? "", /server: Firewall, .*"User-agent: \*\\nDisallow: \/"$/);

  const store = createRinkStore(async () => {
    await fetchRinksPage(url);
    return { en: [], fr: [] };
  });
  await store.start();
  assert.equal(store.getStatus().isCityDown, false);
});

test("doesn't read anything while it can't read robots.txt, and tries again", async (t) => {
  const site = { robotsTxt: () => new Response("", { status: 503 }) };
  const { requests } = fakeSite(t, site);
  const url = "https://broken.example/rinks";
  const signal = AbortSignal.timeout(HOUR_MS);
  await assert.rejects(fetchRinksPage(url), (error: Error) => {
    assert.ok(error instanceof CityUnreachableError);
    assert.match(error.message, /Could not read https:\/\/broken\.example\/robots\.txt: 503/);
    return true;
  });
  // What sites that check for bots answer
  site.robotsTxt = () => new Response("\n<!DOCTYPE html><title>One moment, please...</title>");
  await assert.rejects(fetchCityPage(url, signal), /robots\.txt: it is a web page.*One moment/);
  site.robotsTxt = () => new Response("", { status: 403 });
  await assert.rejects(fetchCityPage(url, signal), /robots\.txt: 403/);
  assert.deepEqual(new Set(requests), new Set(["/robots.txt"]));

  site.robotsTxt = () => new Response("Not Found", { status: 404 });
  assert.equal(
    await fetchCityPage(url, signal),
    "Page",
    "A site without the file allows everything"
  );
});

test("logs a delay that a city asks for, since we don't follow it yet", async (t) => {
  const logs = getLogsToCheck(t);
  fakeSite(t, { robotsTxt: () => new Response("User-agent: *\nCrawl-delay: 10") });
  await fetchRinksPage("https://slow.example/rinks");
  assert.match(logs.join("\n"), /slow\.example\/robots\.txt has a Crawl-delay.*: 10$/);
});
