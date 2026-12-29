import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { CityUnreachableError } from "../../src/parsers/cityPage.js";
import { getPointeClaireRinks } from "../../src/parsers/pointeClaireRinks.js";
import { getParkKey, groupByLocation } from "../../src/public/rinkFilters.js";
import { answerPointeClaire, getPointeClaireTable, hideLogs } from "./fakeCity.js";

hideLogs();

const SAVED = { en: getPointeClaireTable("en"), fr: getPointeClaireTable("fr") };

/** Replaces Pointe-Claire's site until the test ends */
function useTables(t: TestContext, tables: typeof SAVED | null): void {
  t.mock.method(globalThis, "fetch", (input: string) =>
    Promise.resolve(answerPointeClaire(new URL(input), tables))
  );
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

test("new places are in the list, but not on the map until their position is known", async (t) => {
  useTables(
    t,
    edit((html) =>
      html.replace("/parc-valois", "/parc-nouveau").replace("/parc-ovide", "/parc-autre")
    )
  );
  const { en } = await getPointeClaireRinks();
  assert.equal(en.length, 20);
  assert.equal(en[1]?.name, "Valois Park");
  assert.equal(en[1].lat, undefined);
  assert.equal(en[1].pageName, undefined);
  assert.equal(new Set(toClient(en).map(getParkKey)).size, 11, "They stay apart from each other");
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
