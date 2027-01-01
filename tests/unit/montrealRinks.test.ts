import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { CityUnreachableError } from "../../src/parsers/cityPage.js";
import { parseMontrealRinks } from "../../src/parsers/montrealRinks.js";
import type { Rink } from "../../src/types/rink.js";
import {
  fakeCity,
  getLogsToCheck,
  getSavedListing,
  hideLogs,
  ignoreRobotsTxt,
  listingPage,
  rinkHtml,
  SAVED_ON,
  setNow,
} from "./fakeCity.js";

hideLogs();
ignoreRobotsTxt();

/** Parses one rink with this HTML from the French page, or returns undefined if it is skipped */
async function parseFrench(t: TestContext, html: string): Promise<Rink | undefined> {
  t.mock.reset();
  fakeCity(t, { en: [], fr: [html, rinkHtml({ name: "Another one" })] });
  const { rinksFr } = await parseMontrealRinks();
  return rinksFr.length > 1 ? rinksFr[0] : undefined;
}

test("reads every rink on the city's saved pages", async (t) => {
  setNow(t, SAVED_ON);
  const listings = { en: getSavedListing("en"), fr: getSavedListing("fr") };
  const requests = fakeCity(t, listings);
  const { rinksEn, rinksFr } = await parseMontrealRinks();

  // Of the 227 listed, one has no status or date ("Not available")
  assert.equal(listings.fr.length, 227);
  assert.equal(rinksEn.length, 226);
  assert.equal(rinksFr.length, 226);
  assert.equal(requests.length, 24, "12 pages in each language, each requested once");
  assert.equal(new Set(requests).size, 24);

  const openCount = listings.fr.filter((html) => />Ouvert</.test(html)).length;
  assert.ok(openCount > 0);
  assert.equal(rinksFr.filter((rink) => rink.isOpen).length, openCount);

  for (const rink of [...rinksEn, ...rinksFr]) {
    assert.ok(rink.lastUpdated && rink.lastUpdated <= SAVED_ON, `${rink.name}: has a past date`);
    assert.ok(![rink.name, rink.address].includes("Unknown"), `${rink.name}: has all its texts`);
    assert.match(rink.hyperlink, /^https:\/\/montreal\.ca\/(en\/places|lieux)\/./);
  }
  // Both languages say the same about them. Their names and addresses are written differently.
  const summarize = (rinks: readonly Rink[]) =>
    rinks.map((rink) => `${rink.isOpen}, ${rink.lastUpdated?.toISOString()}`).sort();
  assert.deepEqual(summarize(rinksEn), summarize(rinksFr));
});

test("logs the statuses that it doesn't know, once each", async (t) => {
  const readLogs = async (en: readonly string[], fr: readonly string[]) => {
    t.mock.reset();
    const logs = getLogsToCheck(t);
    fakeCity(t, { en, fr });
    await parseMontrealRinks();
    return logs;
  };
  assert.deepEqual(await readLogs(getSavedListing("en"), getSavedListing("fr")), []);

  const badge = "Partiellement ouvert";
  const isNew = rinkHtml({ badge });
  const logs = await readLogs([], [...Array<string>(25).fill(isNew), rinkHtml()]);
  assert.equal(logs.length, 1, "Also if they are on several pages");
  assert.match(logs[0] ?? "", /Montréal has a new status, .*"Partiellement ouvert"/);

  // Rinks without a date are left out, which the city does for those that aren't available
  assert.equal((await readLogs([], [rinkHtml(), rinkHtml({ badge, updated: "" })])).length, 1);
  const unavailable = { badge: "Non disponible" };
  assert.deepEqual(await readLogs([], [rinkHtml(), rinkHtml({ ...unavailable, updated: "" })]), []);
  assert.equal((await readLogs([], [rinkHtml(unavailable)])).length, 1, "It would show as closed");
});

test("reads all the details of a rink", async (t) => {
  setNow(t, SAVED_ON);
  const html = rinkHtml({ name: "Carré d&#39;Hibernia", badge: "Ouvert" });
  assert.deepEqual(await parseFrench(t, html), {
    type: "Patinoire avec bandes",
    iceStatus: "Ouvert",
    lastUpdatedRaw: "5\u00a0mars à 11\u00a0h\u00a030",
    lastUpdated: new Date("2026-03-05T16:30:00Z"),
    isOpen: true,
    name: "Carré d'Hibernia",
    hyperlink: "https://montreal.ca/lieux/parc-test",
    address: "1, rue Test",
    city: "Montréal",
    source: "montreal",
  });
});

test("understands the city's dates", async (t) => {
  // Page text, when it is read, what it means
  const cases = [
    ["en", "January 4 - 10:10 am", "2026-01-10T12:00:00Z", "2026-01-04T15:10:00.000Z"],
    ["en", "January 4 - 12:06 pm", "2026-01-10T12:00:00Z", "2026-01-04T17:06:00.000Z"],
    ["en", "January 4 - 12:06 am", "2026-01-10T12:00:00Z", "2026-01-04T05:06:00.000Z"],
    ["en", "January 1 - 9:00 am", "2026-01-10T12:00:00Z", "2026-01-01T14:00:00.000Z"],
    ["fr", "4 janvier à 13 h 05", "2026-01-10T12:00:00Z", "2026-01-04T18:05:00.000Z"],
    ["fr", "1 janvier à 9 h 00", "2026-01-10T12:00:00Z", "2026-01-01T14:00:00.000Z"],
    ["fr", "1er janvier à 9 h 00", "2026-01-10T12:00:00Z", "2026-01-01T14:00:00.000Z"],
    ["fr", "11 février à 0 h 05", "2026-02-20T12:00:00Z", "2026-02-11T05:05:00.000Z"],
    ["fr", "2 août à 23 h 59", "2026-08-20T12:00:00Z", "2026-08-03T03:59:00.000Z"], // Summer time
    // The year isn't written: last year's dates, read in January
    ["fr", "30 décembre à 6 h 03", "2027-01-02T12:00:00Z", "2026-12-30T11:03:00.000Z"],
    ["en", "December 30 - 6:03 am", "2027-01-02T12:00:00Z", "2026-12-30T11:03:00.000Z"],
    // New Year's Eve in Montreal, when it is already January 1 for the server
    ["en", "December 31 - 8:00 pm", "2027-01-01T02:00:00Z", "2027-01-01T01:00:00.000Z"],
    // A clock that is slightly ahead of ours
    ["en", "January 10 - 7:05 am", "2026-01-10T12:00:00Z", "2026-01-10T12:05:00.000Z"],
  ] as const;

  for (const [lang, text, now, expected] of cases) {
    await t.test(`${text}, read on ${now.slice(0, 10)}`, async (t) => {
      setNow(t, now);
      const prefix = lang === "fr" ? "Mis à jour le" : "Last updated";
      for (const spaced of [text, text.replace(/ (?=janv|févr|août|déc|h|\d)/g, "&nbsp;")]) {
        const items = [rinkHtml({ updated: `${prefix}<!-- --> <!-- -->${spaced}` })];
        fakeCity(t, { en: [], fr: [], [lang]: items });
        const { rinksEn, rinksFr } = await parseMontrealRinks();
        const rink = (lang === "fr" ? rinksFr : rinksEn)[0];
        assert.equal(rink?.lastUpdated?.toISOString(), expected, spaced);
      }
    });
  }
});

test("only calls a rink open if the city clearly does", async (t) => {
  assert.equal((await parseFrench(t, rinkHtml({ badge: " OUVERT " })))?.isOpen, true);
  for (const badge of ["Fermé", "Non disponible", "Ouvert bientôt", ""]) {
    assert.notEqual((await parseFrench(t, rinkHtml({ badge })))?.isOpen, true, badge);
  }
});

test("copes with rinks that are incomplete or odd", async (t) => {
  const withoutDate = await parseFrench(t, rinkHtml({ updated: "" }));
  assert.equal(withoutDate, undefined, "Skips a rink without a date");

  const withoutType = await parseFrench(t, rinkHtml({ type: " " }));
  assert.equal(withoutType, undefined, "Skips a rink without a type");

  const unknownMonth = await parseFrench(
    t,
    rinkHtml({ updated: "Mis à jour le 4 brumaire à 13 h 05" })
  );
  assert.equal(unknownMonth?.lastUpdated, null);
  assert.equal(unknownMonth?.lastUpdatedRaw, "4 brumaire à 13 h 05");

  const nameless = await parseFrench(t, rinkHtml({ name: "", address: "" }));
  assert.equal(nameless?.name, "Unknown");
  assert.equal(nameless?.address, "Unknown");

  const linked = await parseFrench(t, rinkHtml({ href: "https://example.com/parc" }));
  assert.equal(linked?.hyperlink, "https://example.com/parc");
});

test("one bad rink doesn't lose the others", async (t) => {
  fakeCity(t, {
    en: [],
    fr: [rinkHtml({ name: "A" }), "<li class='list-element'>???</li>", rinkHtml({ name: "B" })],
  });
  const { rinksFr } = await parseMontrealRinks();
  assert.deepEqual(
    rinksFr.map((rink) => rink.name),
    ["A", "B"]
  );
});

test("fails instead of showing part of the rinks", async (t) => {
  const items = Array.from({ length: 45 }, () => rinkHtml());

  await t.test("when the number of results is missing", async (t) => {
    t.mock.method(globalThis, "fetch", () =>
      Promise.resolve(new Response("<h2>Oops</h2>" + items.join("")))
    );
    await assert.rejects(parseMontrealRinks(), (error: Error) => {
      assert.match(error.message, /total number of results/);
      assert.ok(!(error instanceof CityUnreachableError));
      return true;
    });
  });

  await t.test("when none of the results can be read", async (t) => {
    fakeCity(t, { en: ["<li>New design</li>"], fr: ["<li>New design</li>"] });
    await assert.rejects(parseMontrealRinks(), /any of the results/);
  });

  await t.test("when one of the pages has an error", async (t) => {
    t.mock.method(globalThis, "fetch", (input: string) => {
      const page = Number(new URL(input).searchParams.get("page"));
      const lang = input.includes("/en/") ? "en" : "fr";
      return Promise.resolve(
        page === 3
          ? new Response("", { status: 503, statusText: "Unavailable" })
          : new Response(listingPage(lang, items, page))
      );
    });
    await assert.rejects(parseMontrealRinks(), (error: Error) => {
      assert.match(error.message, /page=3: 503/);
      assert.ok(error instanceof CityUnreachableError);
      return true;
    });
  });

  await t.test("when the city's site doesn't answer", async (t) => {
    const timeLimits: number[] = [];
    t.mock.method(AbortSignal, "timeout", (ms: number) => {
      timeLimits.push(ms);
      return AbortSignal.abort();
    });
    t.mock.method(globalThis, "fetch", (_input: string, init?: RequestInit) =>
      Promise.reject(new Error(init?.signal?.aborted ? "Too slow" : "No time limit"))
    );
    await assert.rejects(parseMontrealRinks(), (error: Error) => {
      assert.match(error.message, /Too slow/);
      assert.ok(error instanceof CityUnreachableError);
      return true;
    });
    assert.deepEqual(timeLimits, [20_000, 20_000]);
  });
});

test("the city can have no rinks at all", async (t) => {
  const requests = fakeCity(t, { en: [], fr: [] });
  assert.deepEqual(await parseMontrealRinks(), { rinksEn: [], rinksFr: [] });
  assert.equal(requests.length, 2);
});
