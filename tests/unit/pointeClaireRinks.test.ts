import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { CityUnreachableError } from "../../src/parsers/cityPage.js";
import { getPointeClaireRinks } from "../../src/parsers/pointeClaireRinks.js";
import { getParkKey, groupByLocation } from "../../src/public/rinkFilters.js";
import {
  answerPointeClaire,
  getPointeClaireTable,
  hideLogs,
  readParkPositions,
  useParkPositions,
} from "./fakeCity.js";

hideLogs();
useParkPositions({});

const SAVED = { en: getPointeClaireTable("en"), fr: getPointeClaireTable("fr") };

const PARKS_URL =
  "https://www.pointe-claire.ca/territoire-et-urbanisme/lieux-et-secteurs-de-pointe-claire/trouvez-un-lieu";

/**
 * Replaces Pointe-Claire's site until the test ends.
 * @param parkPages - Its pages about parks, by their address. The others don't exist.
 * @returns The addresses requested so far
 */
function useTables(
  t: TestContext,
  tables: typeof SAVED | null,
  parkPages: Readonly<Record<string, string>> = {}
): readonly string[] {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", (input: string) => {
    requests.push(input);
    const page = parkPages[input];
    return Promise.resolve(
      page === undefined ? answerPointeClaire(new URL(input), tables) : new Response(page)
    );
  });
  return requests;
}

/** Makes a page about a park like the city's. They all have City Hall's position too. */
function parkPage(marker: string): string {
  return `<!DOCTYPE html><html><body><script type="text/javascript">
        const marker = new google.maps.Marker({
            ${marker}
            map: map,
        });
</script><script type="application/ld+json">{"geo":{"@type":"GeoCoordinates","latitude":"45.448733","longitude":"-73.817254"}}</script></body></html>`;
}

/** Gets what the site warned about in its logs until the test ends */
function getWarnings(t: TestContext): readonly string[] {
  const warnings: string[] = [];
  t.mock.method(console, "warn", (line: string) => warnings.push(line));
  return warnings;
}

/** Changes the saved tables, which has to change something */
function edit(change: (html: string) => string): typeof SAVED {
  const edited = { en: change(SAVED.en), fr: change(SAVED.fr) };
  assert.notDeepEqual(edited, SAVED);
  return edited;
}

test("reads every rink in the saved tables, the same in both languages", async (t) => {
  useTables(t, SAVED);
  const { en, fr } = await getPointeClaireRinks();
  assert.equal(en.length, 20);
  assert.equal(groupByLocation(toClient(en)).size, 11);
  const summarize = (rinks: typeof en) =>
    rinks.map(({ lat, lng, isOpen, lastUpdated }) => ({ lat, lng, isOpen, lastUpdated }));
  assert.deepEqual(summarize(en), summarize(fr));
  for (const rink of [...en, ...fr]) {
    assert.ok(rink.name && rink.address && rink.type && rink.pageName, JSON.stringify(rink));
    assert.ok(Math.abs((rink.lat ?? 0) - 45.445) < 0.025, `${rink.name} is in Pointe-Claire`);
    assert.ok(Math.abs((rink.lng ?? 0) + 73.815) < 0.03, `${rink.name} is in Pointe-Claire`);
    assert.equal(rink.isOpen, false);
  }
  for (const rinks of [en, fr]) {
    assert.equal(new Set(rinks.map(({ pageName }) => pageName)).size, 11, "Addresses are unique");
  }
});

function toClient(rinks: Awaited<ReturnType<typeof getPointeClaireRinks>>["en"]) {
  return rinks.map((rink) => ({ ...rink, lastUpdated: rink.lastUpdated?.toISOString() ?? null }));
}

test("reads all the details of a rink", async (t) => {
  useTables(t, SAVED);
  const { en, fr } = await getPointeClaireRinks();
  const both = {
    ...{ lastUpdated: new Date("2026-12-29T02:43:00Z"), isOpen: false },
    ...{ city: "Pointe-Claire", source: "pointe-claire", lat: 45.45246, lng: -73.79406 },
  };
  assert.deepEqual(en[1], {
    ...both,
    type: "Large ice refrigerated rink",
    iceStatus: "Closed",
    lastUpdatedRaw: "December 28, 2026 at 9:43 p.m.",
    name: "Valois Park",
    hyperlink:
      "https://www.pointe-claire.ca/en/culture-sports-and-recreation/parks-and-outdoor-facilities/outdoor-rinks",
    address: "Belmont Avenue",
    pageName: "valois-park",
  });
  assert.deepEqual(fr[1], {
    ...both,
    type: "Grande patinoire réfrigérée",
    iceStatus: "Fermé",
    lastUpdatedRaw: "28 décembre 2026 à 21h43",
    name: "Parc Valois",
    hyperlink:
      "https://www.pointe-claire.ca/bibliotheque-culture-sports-et-loisirs/parcs-et-installations-exterieures/patinoires-exterieures",
    address: "Avenue Belmont",
    pageName: "parc-valois",
  });
  assert.equal(en[2]?.name, "Valois Park", "The second rink there has no name in the table");
  assert.equal(en[2].type, "Small ice rink");
});

test("only calls a rink open if the city clearly does", async (t) => {
  for (const [en, fr, isOpen] of [
    ["Open", "Ouvert", true],
    ["Partially open", "Partiellement ouvert", false],
    ["Closed", "Fermé", false],
  ] as const) {
    useTables(t, {
      en: SAVED.en.replace(">Closed<", `>${en}<`),
      fr: SAVED.fr.replace(">Fermé<", `>${fr}<`),
    });
    const rinks = await getPointeClaireRinks();
    for (const [first, second] of [rinks.en, rinks.fr]) {
      assert.equal(first?.isOpen, isOpen);
      assert.equal(second?.isOpen, false);
    }
    assert.equal(rinks.en[0]?.iceStatus, en);
  }
});

test("logs statuses that it doesn't know, since those rinks may be open", async (t) => {
  const warnings = getWarnings(t);
  useTables(t, SAVED);
  await getPointeClaireRinks();
  assert.deepEqual(warnings, []);
  useTables(
    t,
    edit((html) => html.replace(/>(Closed|Fermé)</g, ">Ouverte<"))
  );
  const { fr } = await getPointeClaireRinks();
  assert.equal(fr[0]?.isOpen, false);
  assert.equal(warnings.length, 2, "Once per language, not per rink");
  assert.match(warnings[0] ?? "", /"Ouverte"/);
});

test("understands the table's dates", async (t) => {
  for (const [en, fr, expected] of [
    ["December 26, 2026 at 4:00 p.m.", "26 décembre 2026 à 16h00", "2026-12-26T21:00:00.000Z"],
    ["January 1, 2027 at 12:05 a.m.", "1er janvier 2027 à 0h05", "2027-01-01T05:05:00.000Z"],
    ["February 3, 2027 at 12:30 p.m.", "3 février 2027 à 12 h 30", "2027-02-03T17:30:00.000Z"],
    ["March 20, 2027 at 9:00 a.m.", "20 mars 2027 à 9h00", "2027-03-20T13:00:00.000Z"], // Summer time
    ["this morning", "ce matin", undefined],
  ] as const) {
    useTables(t, {
      en: SAVED.en.replace("December 28, 2026 at 9:43 p.m.", en),
      fr: SAVED.fr.replace("28 décembre 2026 à 21h43", fr),
    });
    const rinks = await getPointeClaireRinks();
    assert.equal(rinks.en[0]?.lastUpdated?.toISOString(), expected, en);
    assert.equal(rinks.fr[0]?.lastUpdated?.toISOString(), expected, fr);
    assert.equal(rinks.en[0]?.lastUpdatedRaw, en, "Keeps the city's words");
  }
});

test("a new park is where the city says, until someone checks it", async (t) => {
  const tables = edit((html) =>
    html.replace("/parc-valois", "/parc-valois-nord").replace("/parc-ovide", "/parc-autre")
  );
  const newPark = `${PARKS_URL}/parc-valois-nord`;
  const pages = {
    [newPark]: parkPage(
      "position: {\n                lat: 45.4516804,\n                lng: -73.7929708,\n            },"
    ),
    [`${PARKS_URL}/parc-autre`]: parkPage(""),
  };
  const position = { lat: 45.4516804, lng: -73.7929708 };
  useParkPositions({});
  const warnings = getWarnings(t);
  let requests = useTables(t, tables, pages);
  const { en, fr } = await getPointeClaireRinks();
  for (const rinks of [en, fr]) {
    assert.equal(rinks.length, 20);
    const [, large, small] = rinks;
    for (const { lat, lng, pageName } of [large, small].flatMap((rink) => rink ?? [])) {
      assert.deepEqual({ lat, lng, pageName }, { ...position, pageName: "parc-valois-nord" });
    }
    const other = rinks.filter(({ lat }) => lat === undefined);
    assert.equal(other.length, 2);
    assert.ok(
      other.every(({ name }) => name.includes("Ovide")),
      "Its page only has City Hall's"
    );
    assert.equal(groupByLocation(toClient(rinks)).size, 10);
    assert.equal(new Set(toClient(rinks).map(getParkKey)).size, 11, "The list has all of them");
  }
  assert.equal(requests.filter((url) => url === newPark).length, 1, "For both languages");
  assert.deepEqual(readParkPositions(), { [newPark]: position });
  assert.equal(warnings.filter((line) => line.includes("parc-valois-nord")).length, 1);

  // Once it is checked, the logs don't mention it anymore
  useParkPositions({ [newPark]: { ...position, checked: "2027-01-05" } });
  requests = useTables(t, tables, pages);
  assert.equal((await getPointeClaireRinks()).en[1]?.lat, position.lat);
  assert.ok(!requests.includes(newPark));
  assert.equal(warnings.filter((line) => line.includes("parc-valois-nord")).length, 1);
});

test("a new place that links to another site is in the list, but not on the map", async (t) => {
  const requests = useTables(
    t,
    edit((html) =>
      html.replace(/https:\/\/www\.google\.ca\/maps\/place\/263[^"]*/, "https://example.com/x")
    )
  );
  const { en } = await getPointeClaireRinks();
  assert.equal(en[0]?.lat, undefined);
  assert.equal(en[0]?.pageName, undefined);
  assert.ok(requests.every((url) => url.startsWith("https://www.pointe-claire.ca/")));
});

test("fails rather than show what it can't be sure of", async (t) => {
  for (const [reason, tables, message] of [
    ["the page has no table", null, /Could not find the table/],
    [
      "it has other columns",
      edit((h) => h.replace(/Stat[a-z]+</, "Hours<")),
      /Can't read .* table/,
    ],
    ["it has no date", edit((h) => h.replace(/<span.*?<\/span>/, "")), /Can't read .* table/],
    ["a status is missing", edit((h) => h.replace(/>(Closed|Fermé)</, "><")), /Can't read a row/],
  ] as const) {
    await t.test(`when ${reason}`, async (t) => {
      useTables(t, tables);
      await assert.rejects(getPointeClaireRinks(), (error: Error) => {
        assert.match(error.message, message);
        assert.ok(!(error instanceof CityUnreachableError), "The city's site isn't down");
        return true;
      });
    });
  }

  await t.test("when the site has an error", async (t) => {
    t.mock.method(globalThis, "fetch", () => Promise.resolve(new Response("", { status: 503 })));
    await assert.rejects(getPointeClaireRinks(), CityUnreachableError);
  });
});
