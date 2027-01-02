import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { after, before, test } from "node:test";
import { getPlaces } from "../data/places.js";
import savedRinks from "../data/rinks.json" with { type: "json" };
import { env } from "../../src/env.js";
import { USER_AGENT } from "../../src/parsers/cityPage.js";
import { escapeHtml } from "../../src/public/rinkText.js";
import { getVersion } from "../../src/publicFiles.js";
import { server } from "../../src/server.js";
import {
  fakeCity,
  getSavedListing,
  hideLogs,
  parkPage,
  parkRinkHtml,
  SAVED_ON,
  useParkPositions,
} from "./fakeCity.js";

hideLogs();

const ROOT = new URL("../../", import.meta.url);
let port = 0;

before(async () => {
  env.SITE_URL = "https://example.com";
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  port = address.port;
});

after(() => {
  server.close();
  server.closeAllConnections();
});

/** Requests exactly this path. Fetch would clean it up first. */
function get(path: string): Promise<{
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: string;
}> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path, agent: false }, (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (body += chunk));
        response.on("end", () =>
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body })
        );
      })
      .on("error", reject);
  });
}

test("the home page is French, and keeps the filters in the link", async () => {
  const plain = await get("/");
  assert.equal(plain.status, 302);
  assert.equal(plain.headers.location, "/fr");
  const filtered = await get("/?open=true&search=parc%20la%20fontaine");
  assert.equal(filtered.headers.location, "/fr?open=true&search=parc%20la%20fontaine");
});

test("serves the page in both languages", async () => {
  for (const lang of ["fr", "en"]) {
    const { status, headers, body } = await get(`/${lang}?open=true`);
    assert.equal(status, 200);
    assert.match(headers["content-type"] ?? "", /text\/html/);
    assert.ok(body.includes(`<html lang="${lang}">`));
  }
});

test("our user agent links to a page about the bot, in both languages and without a map", async () => {
  const [, link = ""] = USER_AGENT.match(/\+(https:[^)]+)/) ?? [];
  const { origin, pathname } = new URL(link);
  assert.equal(origin, "https://patinou.ca");
  const { status, headers, body } = await get(pathname);
  assert.equal(status, 200);
  assert.match(headers["content-type"] ?? "", /text\/html/);
  assert.ok(body.includes('<html lang="fr">') && body.includes('<section lang="en">'));
  const [french = "", english = ""] = body.split('<section lang="en">');
  for (const text of [USER_AGENT, "robots.txt", "mailto:contact@patinou.ca", "Candiac"]) {
    assert.ok(french.includes(text) && english.includes(text), text);
  }
  assert.doesNotMatch(body, /googleapis/, "Every map counts toward Google's limit");
});

test("serves our bot's public key where Cloudflare looks for it", async () => {
  const path = "/.well-known/http-message-signatures-directory";
  assert.equal((await get(path)).status, 404, "There is none while developing");
  env.BOT_PRIVATE_KEY = "a".repeat(40);
  const { status, headers, body } = await get(path);
  env.BOT_PRIVATE_KEY = "";
  assert.equal(status, 200);
  assert.equal(headers["content-type"], "application/http-message-signatures-directory+json");
  assert.match(String(headers["signature-input"]), /^sig1=\("@authority";req\);/);
  assert.match(String(headers.signature), /^sig1=:.+:$/);
  assert.match(body, /^\{"keys":\[\{"crv":"Ed25519","kty":"OKP","x":"[\w-]{43}"\}\]\}$/);
});

test("compresses the page for browsers that support it", async () => {
  const plain = await get("/fr");
  assert.equal(plain.headers["content-encoding"], undefined);
  const headers = { "Accept-Encoding": "gzip, deflate, br" };
  const response = await fetch(`http://127.0.0.1:${port}/fr`, { headers });
  assert.equal(response.headers.get("content-encoding"), "gzip");
  assert.equal(response.headers.get("vary"), "Accept-Encoding");
  assert.equal(await response.text(), plain.body);
});

test("doesn't find what isn't there", async () => {
  for (const path of [
    "/de",
    "/fr/",
    "/fr/rinks/parc-jarry",
    "/fr/patinoires/",
    "/fr/patinoires/a/b/c",
    "/english",
    "/api",
    "/public",
    "/public/",
    "/public/nope.js",
    "*",
  ]) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test("tells search engines about both languages", async () => {
  const robots = await get("/robots.txt");
  assert.equal(robots.status, 200);
  assert.ok(robots.body.includes("Sitemap: https://example.com/sitemap.xml"));
  const sitemap = await get("/sitemap.xml");
  assert.equal(sitemap.status, 200);
  assert.ok(sitemap.body.includes("<loc>https://example.com/fr</loc>"));
  assert.ok(sitemap.body.includes("<loc>https://example.com/en</loc>"));
});

test("says which commit is running", async () => {
  env.COMMIT = "9c98081";
  const { status, headers, body } = await get("/version");
  assert.equal(status, 200);
  assert.equal(headers["cache-control"], "no-store");
  assert.deepEqual(JSON.parse(body), { commit: "9c98081" });
});

test("only counts visits on the live site, with GoatCounter's script from our own site", async () => {
  env.COMMIT = null; // While developing
  const paths = ["/fr", "/en", "/bot"];
  for (const path of paths) {
    assert.doesNotMatch((await get(path)).body, /data-goatcounter|count\.js/i);
  }
  env.COMMIT = "9c98081"; // On Railway
  const pages = await Promise.all(paths.map(get));
  env.COMMIT = null;
  for (const page of pages) {
    const [tag = ""] = page.body.match(/<script[^>]*goatcounter[^>]*>/) ?? [];
    assert.match(tag, /^<script async src="\/count\.js"/);
    assert.match(tag, /"no_onload": true/);
  }
  const { status, headers, body } = await get("/count.js");
  assert.equal(status, 200);
  assert.equal(headers["content-type"], "application/javascript");
  assert.equal(body, readFileSync(new URL("src/public/count.js", ROOT), "utf8"));
});

test("serves the favicon", async () => {
  const { status, headers, body } = await get("/favicon.svg");
  assert.equal(status, 200);
  assert.equal(headers["content-type"], "image/svg+xml");
  assert.ok(body.includes("<svg"));
});

test("serves the icon for phones' home screens, which the pages link to", async () => {
  const { status, headers } = await get("/apple-touch-icon.png");
  assert.equal(status, 200);
  assert.equal(headers["content-type"], "image/png");
  assert.ok(
    (await get("/fr")).body.includes('rel="apple-touch-icon" href="/apple-touch-icon.png"')
  );
});

test("serves the pictures for shared links", async () => {
  for (const lang of ["fr", "en"]) {
    const { status, headers } = await get(`/share-${lang}.jpg`);
    assert.equal(status, 200);
    assert.equal(headers["content-type"], "image/jpeg");
  }
});

test(
  "serves the page's scripts",
  { skip: !existsSync(new URL("dist/public/map.js", ROOT)) && "Not built yet" },
  async () => {
    const { status, headers, body } = await get("/public/map.js?v=1");
    assert.equal(status, 200);
    assert.equal(headers["content-type"], "application/javascript");
    assert.equal(body, readFileSync(new URL("dist/public/map.js", ROOT), "utf8"));
  }
);

test(
  "the scripts' addresses have their version, so that Google doesn't mix old ones with new pages",
  { skip: !existsSync(new URL("dist/public/map.js", ROOT)) && "Not built yet" },
  async () => {
    const versions = new Set<string>();
    for (const [page, names] of [
      ["/fr", ["home.js", "map.js"]],
      ["/bot", ["botPage.js"]],
    ] as const) {
      const { body: html } = await get(page);
      const scripts = [...html.matchAll(/ src="\/public\/([^"]*)"/g)].map(([, path]) => path ?? "");
      assert.deepEqual(
        scripts.map((path) => path.split("/").at(-1)),
        names
      );
      for (const path of scripts) {
        const [version = "", name = ""] = path.split("/");
        versions.add(version);
        const script = readFileSync(new URL(`dist/public/${name}`, ROOT), "utf8");
        assert.equal((await get(`/public/${path}`)).body, script);
        // Pages that were opened just before an update ask for the old version
        assert.equal((await get(`/public/0123abcd/${name}`)).body, script);
      }
    }
    assert.equal(versions.size, 1);
    const [version = ""] = versions;
    assert.match(version, /^[0-9a-f]{8}$/);
    // The rinks too, since Google also keeps those
    assert.ok((await get("/fr")).body.includes(`window.__VERSION__ = "${version}";`));
  }
);

test("the version changes with any of the files, and only then", () => {
  const files = { "map.js": "1", "home.js": "2" };
  const version = getVersion(files);
  assert.equal(getVersion({ "home.js": "2", "map.js": "1" }), version);
  for (const changed of [
    { ...files, "map.js": "3" },
    { ...files, "new.js": "" },
    { "map.js": "1" },
    { "map.js": "2", "home.js": "1" },
  ]) {
    assert.notEqual(getVersion(changed), version, JSON.stringify(changed));
  }
});

test("never serves files from outside the public folder", async () => {
  // These all lead to files that exist
  const paths = [
    "/public/0123abcd/../../package.json",
    "/public/0123abcd/../../../package.json",
    "/public/0123abcd/0123abcd/../../../package.json",
    "/public/0123abcd//../../package.json",
    "/public/../../package.json",
    "/public/../index.js",
    "/public/../public/../../package.json",
    "/public/./../../package.json",
    "/public//../../package.json",
    "/public/..\\..\\package.json",
    "/public/../../src/public/map.ts",
    "/public/../../node_modules/node-html-parser/package.json",
    "/public/%2e%2e/%2e%2e/package.json",
    "/public/..%2f..%2fpackage.json",
    "/public/../../../../../../../../etc/passwd",
    "/public/../../../../../../../../proc/self/environ",
    "/public/../publicity",
  ];
  for (const path of paths) {
    const { status, body } = await get(path);
    assert.equal(status, 404, path);
    assert.equal(body, "Not Found", path);
  }
});

test("survives requests that make no sense", async () => {
  const requests = [
    "GET http://xn--/ HTTP/1.1\r\nHost: x\r\n\r\n",
    "GET http://[:: HTTP/1.1\r\nHost: x\r\n\r\n",
    "GET //xn--/ HTTP/1.1\r\nHost: x\r\n\r\n",
    "GET /?%E0%A4%A HTTP/1.1\r\nHost: x\r\n\r\n",
    "GET /public/%00 HTTP/1.1\r\nHost: x\r\n\r\n",
    "GET /fr?\xff\xfe HTTP/1.1\r\nHost: x\r\n\r\n",
    "nonsense\r\n\r\n",
  ];
  for (const request of requests) {
    await new Promise<void>((resolve) => {
      const socket = connect(port, "127.0.0.1", () => socket.end(request, "latin1"));
      socket.on("error", () => resolve());
      socket.on("close", () => resolve());
      socket.resume();
    });
    assert.equal((await get("/fr")).status, 200, `Still works after ${JSON.stringify(request)}`);
  }
});

function parseObject(json: string): Record<string, unknown> {
  const value: unknown = JSON.parse(json);
  assert.ok(typeof value === "object" && value !== null);
  return { ...value };
}

/** Connects to the updates like a page does */
async function followUpdates(
  path = "/api/updates?first",
  headers: http.OutgoingHttpHeaders = {}
): Promise<{
  readonly headers: http.IncomingHttpHeaders;
  /** Waits for the next message */
  next(): Promise<Record<string, unknown>>;
  close(): void;
}> {
  const options = { host: "127.0.0.1", port, path, headers, agent: false };
  const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
    http.get(options, resolve).on("error", reject);
  });
  const messages = createInterface({ input: response })[Symbol.asyncIterator]();
  return {
    headers: response.headers,
    next: async () => {
      assert.equal((await messages.next()).value, "id: 1");
      const { value } = await messages.next();
      assert.equal((await messages.next()).value, "", "An empty line ends each message");
      return parseObject(String(value).replace(/^data: /, ""));
    },
    close: () => response.destroy(),
  };
}

test("lists every rink with its location, and tells pages about new ones", async (t) => {
  const positions: unknown = JSON.parse(readFileSync(new URL("park_positions.json", ROOT), "utf8"));
  const listings = { en: getSavedListing("en"), fr: getSavedListing("fr") };
  useParkPositions(Object(positions));
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: SAVED_ON });

  // The city's site is down when the server starts
  const down = t.mock.method(globalThis, "fetch", () =>
    Promise.reject(new TypeError("fetch failed"))
  );
  const failed = await get("/api/rinks");
  assert.equal(failed.status, 200);
  const noRinks = { version: null, ageMs: null, isCityDown: true, sources: [] };
  assert.deepEqual(JSON.parse(failed.body), { rinks: null, ...noRinks });
  assert.equal((await get("/health")).status, 503);
  for (const path of ["/fr/patinoires/montreal/parc-jarry", "/fr/patinoires/parc-jarry"]) {
    const { status } = await get(path);
    assert.equal(status, 503, "Not 404, so that search engines don't forget the park");
  }
  const early = await get("/fr/patinoires/montreal/parc-jarry");
  assert.ok(early.body.includes('id="map"'));
  assert.ok((await get("/sitemap.xml")).body.includes("<loc>https://example.com/fr</loc>"));
  const logs: string[] = [];
  t.mock.method(console, "info", (line: string) => {
    if (line.startsWith("[LIVE]")) {
      logs.push(line);
    }
  });
  const updates = await followUpdates();
  assert.equal(updates.headers["content-type"], "text/event-stream");
  assert.deepEqual(await updates.next(), noRinks);

  // It is back when the server tries again
  down.mock.restore();
  const [rink] = savedRinks.en.filter(({ hyperlink }) => hyperlink.endsWith("/parc-de-vimy"));
  assert.ok(rink);
  const rinkOnPage = parkRinkHtml({
    type: rink.type,
    condition: "Cleared and resurfaced",
    updated: `Last updated ${rink.lastUpdatedRaw}`,
    badge: rink.iceStatus,
  });
  let finishPage: (html: string) => void = () => undefined;
  const slowPage = new Promise<string>((resolve) => (finishPage = resolve));
  const allRequests = fakeCity(t, listings, { [rink.hyperlink]: slowPage });
  const getListingRequests = () => allRequests.filter((url) => url.includes("?page="));
  t.mock.timers.tick(60 * 1000);
  for (let i = 0; i < 10_000 && !allRequests.includes(rink.hyperlink); i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  t.mock.timers.tick(3000); // Then it doesn't wait for the conditions of the ice anymore
  let { version: firstVersion, ...status } = await updates.next();
  while (String(firstVersion).includes("none")) {
    ({ version: firstVersion, ...status } = await updates.next()); // One city is ready before the other
  }
  assert.equal(typeof firstVersion, "string");
  const { sources, ...overall } = status;
  assert.deepEqual(overall, { ageMs: 0, isCityDown: false });
  assert.ok(Array.isArray(sources));
  assert.deepEqual(
    sources.map((source) => parseObject(JSON.stringify(source)).name),
    ["Montréal", "Pointe-Claire", "Côte-Saint-Luc", "Dorval", "Candiac", "Carignan"]
  );
  assert.equal((await get("/fr/patinoires/montreal/parc-jarry")).status, 200, "Already works");
  assert.equal((await get("/health")).status, 503, "Visitors stay on the old version for now");
  finishPage(parkPage([rinkOnPage]));
  const { version } = await updates.next();
  assert.notEqual(version, firstVersion, "Tells open pages about the conditions");
  assert.equal(getListingRequests().length, 24);
  const isRobotsTxt = (url: string) => url.endsWith("/robots.txt");
  assert.equal(allRequests.filter(isRobotsTxt).length, 6, "Each city's, once");
  const pageRequests = allRequests.filter((url) => !isRobotsTxt(url));
  const isPointeClaire = (url: string) => url.startsWith("https://www.pointe-claire.ca/");
  assert.equal(pageRequests.filter(isPointeClaire).length, 4, "A page and a table per language");
  const isCoteSaintLuc = (url: string) => url.startsWith("https://cotesaintluc.org/");
  assert.equal(pageRequests.filter(isCoteSaintLuc).length, 2, "A page per language");
  const isDorval = (url: string) => url.startsWith("https://www.ville.dorval.qc.ca/");
  assert.equal(pageRequests.filter(isDorval).length, 2, "A page per language");
  const isCandiac = (url: string) => url.startsWith("https://candiac.ca/");
  assert.equal(pageRequests.filter(isCandiac).length, 1, "It is only in French");
  const isCarignan = (url: string) => url.startsWith("https://www.carignan.quebec/");
  assert.equal(pageRequests.filter(isCarignan).length, 1, "It is only in French");
  assert.equal(new Set(allRequests).size, allRequests.length, "Reads each page once");
  const requestCount = allRequests.length;
  assert.equal((await get("/health")).status, 200);

  const { headers, body } = await get("/api/rinks");
  assert.equal(headers["content-type"], "application/json");
  assert.equal(allRequests.length, requestCount, "Answers from its copy");
  const response = parseObject(body);
  assert.equal(response.version, version);
  // As lines of text, so that only the ones that differ are shown
  const toLines = (rinks: unknown) => JSON.stringify(rinks).split("},");
  const conditions: string[] = [];
  const isFromMontreal = (rink: unknown) => parseObject(JSON.stringify(rink)).source === "montreal";
  const getRinks = (lang: "en" | "fr"): readonly unknown[] => {
    const rinks = parseObject(JSON.stringify(response.rinks))[lang];
    return Array.isArray(rinks) ? rinks : [];
  };
  assert.equal(getRinks("en").length, savedRinks.en.length + 20 + 6 + 6 + 6 + 5);
  const montrealRinks = {
    en: getRinks("en").filter(isFromMontreal),
    fr: getRinks("fr").filter(isFromMontreal),
  };
  const rinksWithoutConditions: unknown = JSON.parse(
    JSON.stringify(montrealRinks),
    (key, value: unknown) => (key === "iceCondition" ? void conditions.push(String(value)) : value)
  );
  assert.deepEqual(toLines(rinksWithoutConditions), toLines(savedRinks));
  assert.deepEqual(conditions, ["Cleared and resurfaced"], "From the only page that exists");

  // The parks are in the page's HTML, except for links with filters
  for (const lang of ["en", "fr"] as const) {
    const names = getPlaces(savedRinks[lang]).map(({ name }) => escapeHtml(name));
    const page = (await get(`/${lang}`)).body;
    assert.deepEqual(
      names.filter((name) => !page.includes(name)),
      []
    );
    assert.ok(!(await get(`/${lang}?open=true`)).body.includes('class="rink '));
  }

  // Every park has a page in both languages, which the sitemap lists
  const sitemap = (await get("/sitemap.xml")).body;
  const urls = [...sitemap.matchAll(/<loc>https:\/\/example\.com(.*)<\/loc>/g)].map(
    ([, url]) => url
  );
  // Pointe-Claire, Côte-Saint-Luc, Dorval, Candiac and Carignan
  const otherCitiesCount = 11 + 6 + 6 + 6 + 5;
  assert.equal(urls.length, 2 * (1 + getPlaces(savedRinks.fr).length + otherCitiesCount));
  assert.equal(new Set(urls).size, urls.length);
  assert.equal(
    sitemap.match(/<lastmod>\d{4}-\d\d-\d\d</g)?.length,
    urls.length - 2 * (6 + 5),
    "Not Dorval's or Carignan's"
  );
  for (const url of urls.slice(2).filter((_, index) => index % 40 < 2)) {
    assert.equal((await get(url ?? "")).status, 200, url);
  }

  const { body: park } = await get("/en/rinks/montreal/parc-de-vimy");
  for (const text of [
    "<title>Parc de Vimy: Outdoor Skating Rink &amp; Ice Conditions | Patinou</title>",
    '<link rel="canonical" href="https://example.com/en/rinks/montreal/parc-de-vimy">',
    'hreflang="fr" href="https://example.com/fr/patinoires/montreal/parc-jacques-parizeau"',
    '<body class="details-open">',
    "Rinks near Parc de Vimy",
    "Cleared and resurfaced",
  ]) {
    assert.ok(park.includes(text), text);
  }
  assert.equal(park.match(/class="rink /g)?.length, 5, "Only has the parks nearby");

  const { body: other } = await get("/fr/patinoires/pointe-claire/parc-valois");
  for (const text of [
    "<title>Parc Valois : ",
    'content="Parc Valois, Avenue Belmont, Pointe-Claire. ',
    "d&#39;après la Ville de Pointe-Claire : Grande patinoire réfrigérée, Petite patinoire.",
    'hreflang="en" href="https://example.com/en/rinks/pointe-claire/valois-park"',
    '"addressLocality": "Pointe-Claire"',
    "/patinoires-exterieures",
  ]) {
    assert.ok(other.includes(text), text);
  }

  const { body: annex } = await get("/en/rinks/cote-saint-luc/trudeau-park-annex");
  for (const text of [
    "<title>Trudeau Park: Annex: ",
    'content="Trudeau Park: Annex, 6985 Mackle Road, Côte-Saint-Luc. ',
    'hreflang="fr" href="https://example.com/fr/patinoires/cote-saint-luc/parc-trudeau-annexe"',
    '<div class="ice-condition">Good</div>',
  ]) {
    assert.ok(annex.includes(text), text);
  }

  const { body: covered } = await get("/en/rinks/dorval/refrigerated-covered-rink");
  assert.ok(covered.includes("Status update time unknown"));

  const { body: haendel } = await get("/en/rinks/candiac/parc-haendel");
  for (const text of [
    'content="Parc Haendel, 33, rue de Fribourg, Candiac. ',
    'hreflang="fr" href="https://example.com/fr/patinoires/candiac/parc-haendel"',
    '<div>Patinoire réfrigérée couverte<div class="ice-condition">Good</div>',
  ]) {
    assert.ok(haendel.includes(text), text);
  }

  const { body: carignan } = await get("/en/rinks/carignan/parc-du-centre-multifonctionnel");
  for (const text of [
    "1559, rue de l&#39;École, Carignan. ",
    "<div>Patinoire couverte et réfrigérée</div>",
    "Status update time unknown",
  ]) {
    assert.ok(carignan.includes(text), text);
  }

  // Old addresses, without the city, and other names of a park lead to its page in one step, and
  // keep the filters
  const longName = "patinoire-bleu-blanc-bouge-du-parc-willibrord";
  for (const [from, to] of [
    ["/fr/patinoires/parc-jarry", "/fr/patinoires/montreal/parc-jarry"],
    ["/en/rinks/parc-jarry", "/en/rinks/montreal/parc-jarry"],
    ["/en/rinks/parc-jarry?open=true", "/en/rinks/montreal/parc-jarry?open=true"],
    ["/fr/patinoires/parc-jarry/", "/fr/patinoires/montreal/parc-jarry"],
    ["/fr/patinoires/montreal/parc-jarry/", "/fr/patinoires/montreal/parc-jarry"],
    [`/fr/patinoires/${longName}?open=true`, "/fr/patinoires/montreal/parc-willibrord?open=true"],
    [`/fr/patinoires/montreal/${longName}`, "/fr/patinoires/montreal/parc-willibrord"],
    ["/en/rinks/parc-jacques-parizeau", "/en/rinks/montreal/parc-de-vimy"],
    ["/en/rinks/montreal/parc-jacques-parizeau", "/en/rinks/montreal/parc-de-vimy"],
  ] as const) {
    const { status, headers } = await get(from);
    assert.deepEqual([status, headers.location], [301, to]);
  }
  // The addresses from before are the same without the city, so all of them still work
  for (const url of urls.slice(2, -2 * otherCitiesCount)) {
    const oldUrl = url?.replace("/montreal/", "/") ?? "";
    assert.notEqual(oldUrl, url);
    const { status, headers } = await get(oldUrl);
    assert.deepEqual([status, headers.location], [301, url]);
  }
  for (const path of [
    "/fr/patinoires/parc-nulle-part",
    "/fr/patinoires/montreal/parc-nulle-part",
    "/fr/patinoires/laval/parc-jarry",
    "/en/rinks/montreal",
    "/en/rinks/%3Cimg%3E",
  ]) {
    const missing = await get(path);
    assert.equal(missing.status, 404);
    assert.ok(missing.body.includes('id="map"'), "Still shows the map");
    assert.ok(!missing.body.includes('details-open">'));
  }

  // Logs how many pages are open, and for how long
  updates.close();
  for (let i = 0; i < 1000 && logs.length < 2; i++) {
    await new Promise((resolve) => setImmediate(resolve)); // Until the server notices
  }
  assert.deepEqual(logs, [
    "[LIVE] Opened - Open pages: 1 - IP: 127.0.0.1 - User-Agent: unknown",
    "[LIVE] Left after 63 s - Open pages: 0 - IP: 127.0.0.1 - User-Agent: unknown",
  ]);

  // Only a page's first connection counts as opening it
  logs.length = 0;
  const again = [
    await followUpdates("/api/updates"), // It was shown again
    await followUpdates("/api/updates?first", { "Last-Event-ID": "1" }), // By the browser itself
  ];
  assert.deepEqual(
    logs.map((line) => line.split(" - ", 1)[0]),
    ["[LIVE] Connected", "[LIVE] Connected"]
  );
  again.forEach((connection) => connection.close());
});
