import assert from "node:assert/strict";
import { test } from "node:test";
import savedRinks from "../data/rinks.json" with { type: "json" };
import {
  countUndatedRinks,
  createSearchIndex,
  filterRinks,
  filtersFromQuery,
  filtersToQuery,
  getNearbyPlaces,
  getLocationKey,
  groupByLocation,
  simplifyForSearch,
  type FilterState,
  type Rink,
} from "../../src/public/rinkFilters.js";
import { SAVED_ON, setNow } from "./fakeCity.js";

const RINKS: readonly Rink[] = savedRinks.fr;
const INDEX = createSearchIndex(RINKS);

const NO_FILTERS: FilterState = {
  showOpenOnly: false,
  showMultipleRinks: false,
  searchTerm: "",
  lastUpdatedFilter: "all",
  includeUndated: false,
};

function filter(filters: Partial<FilterState>, rinks = RINKS): readonly Rink[] {
  const index = rinks === RINKS ? INDEX : createSearchIndex(rinks);
  return filterRinks(rinks, { ...NO_FILTERS, ...filters }, index).map(({ rink }) => rink);
}

function makeRink(details: Partial<Rink>): Rink {
  return {
    type: "Patinoire avec bandes",
    iceStatus: "Fermé",
    lastUpdatedRaw: "",
    lastUpdated: null,
    isOpen: false,
    name: "Parc Test",
    hyperlink: "",
    address: "1, rue Test",
    city: "Montréal",
    source: "montreal",
    ...details,
  };
}

test("without filters, shows every rink: open ones first, then the latest updates", () => {
  const shown = filter({});
  assert.equal(shown.length, 226);
  assert.equal(new Set(shown).size, 226);
  const openCount = RINKS.filter((rink) => rink.isOpen).length;
  assert.ok(shown.slice(0, openCount).every((rink) => rink.isOpen));
  for (const group of [shown.slice(0, openCount), shown.slice(openCount)]) {
    const dates = group.map((rink) => rink.lastUpdated ?? "");
    assert.deepEqual(dates, [...dates].sort().reverse());
  }
});

test("remembers where each rink is in the original list", () => {
  for (const { rink, index } of filterRinks(RINKS, NO_FILTERS, INDEX)) {
    assert.equal(RINKS[index], rink);
  }
});

test("filters open rinks", () => {
  const expected = RINKS.filter((rink) => rink.isOpen);
  assert.deepEqual(new Set(filter({ showOpenOnly: true })), new Set(expected));
});

test("filters by when rinks were last updated", (t) => {
  setNow(t, SAVED_ON);
  let previousCount = 0;
  for (const [lastUpdatedFilter, oldest] of [
    ["4h", "2026-12-22T16:00:00Z"],
    ["today", "2026-12-22T05:00:00Z"], // Midnight in Montreal
    ["yesterday", "2026-12-21T05:00:00Z"],
    ["7d", "2026-12-16T05:00:00Z"], // Today is one of the 7 days
  ] as const) {
    const expected = RINKS.filter(
      (rink) => Date.parse(rink.lastUpdated ?? "") >= Date.parse(oldest)
    );
    assert.deepEqual(new Set(filter({ lastUpdatedFilter })), new Set(expected), lastUpdatedFilter);
    assert.ok(expected.length >= previousCount);
    previousCount = expected.length;
  }
  assert.ok(previousCount > 0 && previousCount < RINKS.length);

  const exactly = makeRink({ lastUpdated: "2026-12-22T16:00:00.000Z" });
  const justBefore = makeRink({ lastUpdated: "2026-12-22T15:59:59.999Z" });
  assert.deepEqual(filter({ lastUpdatedFilter: "4h" }, [exactly, justBefore]), [exactly]);
});

test("updates that only have a day count for all of it, but not as from the last hours", (t) => {
  // Those are at midnight in Montreal
  const today = makeRink({ lastUpdated: "2026-12-22T05:00:00.000Z" });
  const yesterday = makeRink({ lastUpdated: "2026-12-21T05:00:00.000Z" });
  const getShown = (): object =>
    Object.fromEntries(
      (["4h", "today", "yesterday"] as const).map((lastUpdatedFilter) => [
        lastUpdatedFilter,
        filter({ lastUpdatedFilter }, [today, yesterday]),
      ])
    );
  setNow(t, SAVED_ON);
  for (const now of ["2026-12-22T14:00:00Z", "2026-12-23T04:59:00Z"]) {
    t.mock.timers.setTime(Date.parse(now));
    assert.deepEqual(getShown(), { "4h": [], today: [today], yesterday: [today, yesterday] }, now);
  }
  t.mock.timers.setTime(Date.parse("2026-12-23T05:01:00Z"));
  assert.deepEqual(getShown(), { "4h": [], today: [], yesterday: [today] }, "The next day");
});

test("rinks with no update time are left out of recent updates, unless they are included", (t) => {
  setNow(t, SAVED_ON);
  const recent = makeRink({ lastUpdated: SAVED_ON.toISOString() });
  const old = makeRink({ lastUpdated: "2026-11-01T17:00:00.000Z" });
  const undated = makeRink({});
  const openAndUndated = makeRink({ isOpen: true });
  const rinks = [undated, recent, old, openAndUndated];
  const count = (filters: Partial<FilterState>, searchTerm = "") =>
    countUndatedRinks(rinks, { ...NO_FILTERS, ...filters, searchTerm }, createSearchIndex(rinks));

  assert.equal(filter({}, rinks).length, 4, "Without the filter, they are all there");
  assert.equal(count({}), 0);
  for (const lastUpdatedFilter of ["4h", "today", "yesterday", "7d"] as const) {
    assert.deepEqual(filter({ lastUpdatedFilter }, rinks), [recent]);
    const included = filter({ lastUpdatedFilter, includeUndated: true }, rinks);
    assert.deepEqual(new Set(included), new Set([recent, undated, openAndUndated]));
    for (const includeUndated of [true, false]) {
      const filters = { lastUpdatedFilter, includeUndated };
      assert.equal(count(filters), 2);
      assert.equal(count({ ...filters, showOpenOnly: true }), 1, "Only those that match the rest");
      assert.equal(count(filters, "nowhere"), 0);
    }
  }
});

test("updates that only have a day may be from the last hours, so they have no update time then", (t) => {
  setNow(t, SAVED_ON);
  const today = makeRink({ lastUpdated: "2026-12-22T05:00:00.000Z" });
  const yesterday = makeRink({ lastUpdated: "2026-12-21T05:00:00.000Z" });
  const rinks = [today, yesterday];
  const show = (lastUpdatedFilter: FilterState["lastUpdatedFilter"]) =>
    filter({ lastUpdatedFilter, includeUndated: true }, rinks);
  for (const [now, expected] of [
    ["2026-12-22T05:30:00Z", [today, yesterday]], // Half past midnight
    ["2026-12-22T08:59:00Z", [today, yesterday]],
    ["2026-12-22T09:01:00Z", [today]], // The last 4 hours are all from today
    ["2026-12-23T04:59:00Z", [today]],
  ] as const) {
    t.mock.timers.setTime(Date.parse(now));
    assert.deepEqual(show("4h"), expected, now);
    assert.deepEqual(filter({ lastUpdatedFilter: "4h" }, rinks), [], now);
    const filters = { ...NO_FILTERS, lastUpdatedFilter: "today" } as const;
    assert.equal(countUndatedRinks(rinks, filters, null), 0, "The day is enough for the others");
  }
});

test("yesterday is right when the clocks change, and dates that can't be read never pass", (t) => {
  setNow(t, new Date("2026-11-02T04:30:00Z")); // 11:30 p.m. on a day of 25 hours
  const october31 = makeRink({ lastUpdated: "2026-10-31T16:00:00.000Z" });
  const unreadable = makeRink({ lastUpdated: "?" });
  const rinks = [october31, unreadable];
  assert.deepEqual(filter({ lastUpdatedFilter: "yesterday" }, rinks), [october31]);
  assert.deepEqual(filter({ lastUpdatedFilter: "today" }, rinks), []);
});

test("filters places with several rinks, counting only those that match the other filters", () => {
  const shown = filter({ showMultipleRinks: true });
  assert.ok(shown.length > 0 && shown.length < RINKS.length);
  for (const group of groupByLocation(shown).values()) {
    assert.ok(group.length > 1);
  }

  const here = { lat: 45.5, lng: -73.6 };
  const open = makeRink({ ...here, isOpen: true });
  const closed = makeRink({ ...here });
  const elsewhere = makeRink({ lat: 45.6, lng: -73.6, isOpen: true });
  const nowhere = [makeRink({}), makeRink({})];
  const rinks = [open, closed, elsewhere, ...nowhere];
  assert.deepEqual(filter({ showMultipleRinks: true }, rinks), [open, closed]);
  assert.deepEqual(filter({ showMultipleRinks: true, showOpenOnly: true }, rinks), []);
});

test("filters add up", (t) => {
  setNow(t, SAVED_ON);
  const all = filter({ showOpenOnly: true, lastUpdatedFilter: "7d", searchTerm: "parc" });
  const recent = new Set(filter({ lastUpdatedFilter: "7d" }));
  const found = new Set(filter({ searchTerm: "parc" }));
  const expected = filter({ showOpenOnly: true }).filter((r) => recent.has(r) && found.has(r));
  assert.ok(expected.length > 0);
  assert.deepEqual(new Set(all), new Set(expected));
});

test("search finds a city's rinks by its name, after better matches until the whole name is typed", () => {
  const inCity = { city: "Pointe-Claire", source: "pointe-claire" };
  const valois = makeRink({ ...inCity, name: "Parc Valois", isOpen: true });
  const oval = makeRink({ ...inCity, name: "Anneau de glace du Village de Pointe-Claire" });
  const inMontreal = makeRink({ name: "Parc de la Pointe-aux-Prairies" });
  const rinks = [valois, makeRink({}), oval, inMontreal];
  for (const searchTerm of ["Pointe-Claire", "pointe claire", "pointe clair", "Point Claire"]) {
    assert.deepEqual(filter({ searchTerm }, rinks), [valois, oval], searchTerm);
  }
  assert.deepEqual(filter({ searchTerm: "claire" }, rinks), [oval, valois]);
  assert.deepEqual(filter({ searchTerm: "pointe" }, rinks), [oval, inMontreal, valois]);

  // Some streets have a city's name too
  const onStreet = makeRink({ address: "5700, chemin de la Côte-Saint-Luc" });
  const inCoteSaintLuc = makeRink({ city: "Côte-Saint-Luc", isOpen: true });
  const both = [onStreet, inCoteSaintLuc];
  assert.deepEqual(filter({ searchTerm: "cote saint luc" }, both), [inCoteSaintLuc, onStreet]);
});

test("search keeps its results while someone types, even if a word misses its last letters", () => {
  const valois = makeRink({ city: "Pointe-Claire", name: "Parc Valois" });
  const lafontaine = makeRink({
    name: "Parc La Fontaine",
    address: "3819, avenue Calixa-Lavallée",
  });
  const hirondelles = makeRink({ address: "12, rue des Hirondelles" });
  const rinks = [valois, lafontaine, hirondelles];
  for (const [typed, expected] of [
    ["Point-claire ", valois],
    ["pointe clai", valois],
    ["calix-lav", lafontaine],
  ] as const) {
    for (let length = 3; length <= typed.length; length++) {
      const searchTerm = typed.slice(0, length);
      assert.deepEqual(filter({ searchTerm }, rinks), [expected], searchTerm);
    }
  }
  // Only the last word can be shorter than 3 letters and still go on, or this would find too much
  assert.deepEqual(filter({ searchTerm: "d'h" }, rinks), []);
  assert.deepEqual(filter({ searchTerm: "point val" }, rinks), [], "Not next to each other");
});

test("search ignores accents, capitals, hyphens and curly apostrophes", () => {
  const names = (searchTerm: string) => new Set(filter({ searchTerm }).map((rink) => rink.name));
  assert.ok(names("francois perrault").has("Parc François-Perrault"));
  for (const [typed, written] of [
    ["francois perrault", "François-Perrault"],
    ["FRANÇOIS PERRAULT", "François-Perrault"],
    ["carre d’hibernia", "Carré d'Hibernia"],
    ["mont royal", "Mont-Royal"],
  ] as const) {
    assert.ok(names(written).size > 0, written);
    assert.deepEqual(names(typed), names(written), typed);
  }
});

test("search finds every rink by its whole name or address, and by its type", () => {
  // Takes turns, and searches only once for what rinks share, since each search takes a few ms
  const texts = RINKS.map((rink, index) => (index % 2 === 0 ? rink.name : rink.address));
  for (const text of new Set([...texts, ...RINKS.map((rink) => rink.type)])) {
    const found = new Set(filter({ searchTerm: text }));
    const missing = RINKS.filter(
      (rink) => [rink.name, rink.address, rink.type].includes(text) && !found.has(rink)
    );
    assert.deepEqual(missing, [], text);
  }
});

test("search finds words in the middle and forgives a typo", () => {
  assert.ok(filter({ searchTerm: "fontaine" }).some((rink) => /Fontaine/.test(rink.name)));
  assert.ok(filter({ searchTerm: "maisonneuv" }).length > 0);
  assert.ok(filter({ searchTerm: "maisoneuve" }).length > 0);
  assert.deepEqual(filter({ searchTerm: "zzzzzz" }), []);
});

test("search shows equally good matches with the open rinks first", () => {
  const closed = makeRink({ name: "Parc Jarry", lastUpdated: "2026-12-22T00:00:00.000Z" });
  const open = makeRink({ name: "Parc Jarry", isOpen: true });
  assert.deepEqual(filter({ searchTerm: "jarry" }, [closed, open]), [open, closed]);
});

test("near the visitor, the closest rinks come first, whatever is searched or filtered", () => {
  const visitor = { lat: 45.5, lng: -73.6 };
  const far = makeRink({ name: "Parc Jarry", lat: 45.6, lng: -73.6, isOpen: true });
  const near = makeRink({ name: "Parc Jarry Nord", lat: 45.51, lng: -73.6 });
  const nearAndOpen = makeRink({ ...near, isOpen: true });
  const nowhere = makeRink({ name: "Parc Jarry", isOpen: true });
  const rinks = [nowhere, far, near, nearAndOpen];
  const sort = (filters: Partial<FilterState>) =>
    filterRinks(rinks, { ...NO_FILTERS, ...filters }, createSearchIndex(rinks), visitor).map(
      ({ rink }) => rink
    );
  assert.deepEqual(sort({}), [nearAndOpen, near, far, nowhere]);
  assert.deepEqual(sort({ searchTerm: "jarry" }), [nearAndOpen, near, far, nowhere]);
  assert.deepEqual(sort({ showOpenOnly: true }), [nearAndOpen, far, nowhere]);
});

test("search survives special characters", () => {
  for (const searchTerm of [
    "(",
    "[a",
    "\\",
    "*",
    "'",
    '"',
    "=x",
    "!x",
    "^x",
    "🏒",
    "  ",
    "%",
    "œ",
  ]) {
    assert.doesNotThrow(() => filter({ searchTerm }), searchTerm);
  }
});

test("simplified text keeps every character in its place", () => {
  assert.equal(simplifyForSearch("Parc François-Perrault"), "parc francois perrault");
  assert.equal(simplifyForSearch("Parc Franc\u0327ois"), "parc francois", "Separate accent");
  for (const { name, address, type } of RINKS) {
    for (const text of [name, address, type]) {
      assert.equal(simplifyForSearch(text).length, text.normalize().length, text);
    }
  }
});

test("rinks at the same place are grouped, in order", () => {
  const groups = groupByLocation(RINKS);
  assert.equal(groups.size, 145);
  assert.equal([...groups.values()].flat().length, 226);
  for (const [key, group] of groups) {
    assert.ok(group.every((rink) => getLocationKey(rink) === key));
    const positions = group.map((rink) => RINKS.indexOf(rink));
    assert.deepEqual(
      positions,
      [...positions].sort((a, b) => a - b)
    );
  }
  assert.equal(getLocationKey(makeRink({})), null);
  assert.equal(getLocationKey(makeRink({ lat: 0, lng: 0 })), "0.000000,0.000000");
  assert.equal(groupByLocation([makeRink({})]).size, 0);
});

test("the closest places to a park match the filters, and it says how many rinks those hide", () => {
  const at = (name: string, lat: number, isOpen: boolean) =>
    makeRink({ name, lat, lng: -73.6, isOpen });
  const rinks = [
    at("Far", 45.54, true),
    at("Here", 45.5, true),
    at("Closed", 45.51, false),
    at("Closed", 45.51, false),
    at("Mixed", 45.52, false),
    { ...at("Mixed, open", 45.52, true), hyperlink: "/longer" },
    at("Closed and far", 45.53, false),
    makeRink({ name: "Nowhere", isOpen: true }),
  ];
  const [, here] = rinks;
  assert.ok(here);
  const find = (filteredRinks: readonly Rink[], count: number) => {
    const key = getLocationKey(here) ?? "";
    const { places, hiddenRinkCount } = getNearbyPlaces(rinks, filteredRinks, key, count);
    return [...places.map(({ shownRink }) => shownRink?.name), hiddenRinkCount];
  };
  assert.deepEqual(find(rinks, 2), ["Closed", "Mixed", 0]);
  const open = rinks.filter((rink) => rink.isOpen);
  assert.deepEqual(find(open, 2), ["Mixed, open", "Far", 2], "Only counts what would be shown");
  assert.deepEqual(find(open, 3), ["Mixed, open", "Far", 3]);
  assert.deepEqual(find([here], 2), [4]);
});

test("a link brings back exactly the same filters", () => {
  for (const showOpenOnly of [true, false]) {
    for (const showMultipleRinks of [true, false]) {
      for (const lastUpdatedFilter of ["all", "4h", "today", "yesterday", "7d"] as const) {
        for (const searchTerm of ["", "parc", "d'Hibernia & co", "é+%20 #?=,", "🏒"]) {
          for (const includeUndated of lastUpdatedFilter === "all" ? [false] : [true, false]) {
            const filters = {
              ...{ showOpenOnly, showMultipleRinks, lastUpdatedFilter, searchTerm },
              includeUndated,
            };
            assert.deepEqual(filtersFromQuery(filtersToQuery(filters)), filters);
          }
        }
      }
    }
  }
});

test("links are as short as they can be", () => {
  assert.equal(filtersToQuery(NO_FILTERS), "");
  assert.equal(filtersToQuery({ ...NO_FILTERS, showOpenOnly: true }), "?open=true");
  assert.equal(
    filtersToQuery({ ...NO_FILTERS, lastUpdatedFilter: "4h", searchTerm: "x y" }),
    "?search=x+y&updated=4h"
  );
  assert.equal(
    filtersToQuery({ ...NO_FILTERS, lastUpdatedFilter: "7d", includeUndated: true }),
    "?updated=7d&undated=true"
  );
  assert.equal(
    filtersToQuery({ ...NO_FILTERS, includeUndated: true }),
    "",
    "It does nothing alone"
  );
});

test("old links with hours open the closest option", () => {
  assert.equal(filtersFromQuery("?updated=12h").lastUpdatedFilter, "today");
  assert.equal(filtersFromQuery("?updated=24h").lastUpdatedFilter, "yesterday");
});

test("links that make no sense turn nothing on", () => {
  for (const query of [
    "",
    "?",
    "?open=1&multiple=yes&updated=5h",
    "?undated=true",
    "?x=y",
    "?%E0%A4%A",
  ]) {
    assert.deepEqual(filtersFromQuery(query), NO_FILTERS, query);
  }
});
