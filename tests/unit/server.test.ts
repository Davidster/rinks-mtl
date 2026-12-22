import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { connect } from "node:net";
import { after, before, test } from "node:test";
import savedRinks from "../data/rinks.json" with { type: "json" };
import { env } from "../../src/env.js";
import { server } from "../../src/server.js";
import {
  fakeCity,
  getSavedListing,
  hideLogs,
  SAVED_ON,
  setNow,
  useGeocodingCache,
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

test("doesn't find what isn't there", async () => {
  for (const path of ["/de", "/fr/", "/api", "/public", "/public/", "/public/nope.js", "*"]) {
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

test("serves the favicon", async () => {
  const { status, headers, body } = await get("/favicon.svg");
  assert.equal(status, 200);
  assert.equal(headers["content-type"], "image/svg+xml");
  assert.ok(body.includes("<svg"));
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

test("never serves files from outside the public folder", async () => {
  // These all lead to files that exist
  const paths = [
    "/public/../../package.json",
    "/public/../index.js",
    "/public/../public/../../package.json",
    "/public/./../../package.json",
    "/public//../../package.json",
    "/public/..\\..\\package.json",
    "/public/../../src/public/map.ts",
    "/public/../../node_modules/cheerio/package.json",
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

test("lists every rink with its location, from the city's pages", async (t) => {
  const cache: unknown = JSON.parse(readFileSync(new URL("rinks_geocoding.json", ROOT), "utf8"));
  const listings = { en: getSavedListing("en"), fr: getSavedListing("fr") };

  await t.test("but fails while the city's site is down", async (t) => {
    t.mock.method(globalThis, "fetch", () => Promise.reject(new TypeError("fetch failed")));
    const { status, body } = await get("/api/rinks");
    assert.equal(status, 500);
    assert.deepEqual(JSON.parse(body), { error: "Internal Server Error" });
  });

  await t.test("and works again once it is back", async (t) => {
    useGeocodingCache(Object(cache));
    setNow(t, SAVED_ON);
    const requests = fakeCity(t, listings);
    const { status, headers, body } = await get("/api/rinks");
    assert.equal(status, 200);
    assert.equal(headers["content-type"], "application/json");
    // Google isn't needed, since the repo has every address
    assert.ok(requests.every((url) => url.startsWith("https://montreal.ca/")));
    // As lines of text, so that only the ones that differ are shown
    const toLines = (response: unknown) => JSON.stringify(response).split("},");
    assert.deepEqual(toLines(JSON.parse(body)), toLines({ rinks: savedRinks }));
  });
});
