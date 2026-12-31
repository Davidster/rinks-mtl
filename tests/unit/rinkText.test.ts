import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import savedRinks from "../data/rinks.json" with { type: "json" };
import { createSearchIndex, filterRinks, type Rink } from "../../src/public/rinkFilters.js";
import {
  escapeHtml,
  formatDistance,
  formatUpdated,
  highlightText,
  parkDetailsHtml,
  rinksListHtml,
  updatedTimeHtml,
} from "../../src/public/rinkText.js";
import { getClientTranslations } from "../../src/public/translations.js";
import { JSDOM } from "../page/loadJsdom.js";
import { SAVED_ON, setNow } from "./fakeCity.js";

const FR = getClientTranslations("fr");
const EN = getClientTranslations("en");
const [FIRST_RINK] = savedRinks.fr;
assert.ok(FIRST_RINK);
const RINK: Rink = FIRST_RINK;

const { body } = new JSDOM().window.document;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Formats a date in both languages as seen at some moment, with plain spaces */
function format(t: TestContext, updated: string, now: string): readonly [string, string] {
  t.mock.timers.reset();
  setNow(t, now);
  const rink = { ...RINK, lastUpdated: updated };
  const clean = (text: string) => text.replace(/\s/g, " ");
  return [clean(formatUpdated(rink, EN)), clean(formatUpdated(rink, FR))];
}

test("says when a rink was updated in few words", (t) => {
  const now = "2026-12-22T17:00:00Z"; // Noon in Montreal
  assert.deepEqual(format(t, "2026-12-22T15:06:00Z", now), [
    "today 10:06 a.m.",
    "aujourd'hui 10 h 06",
  ]);
  assert.deepEqual(format(t, "2026-12-21T21:12:00Z", now), ["yesterday 4:12 p.m.", "hier 16 h 12"]);
  assert.deepEqual(format(t, "2026-04-14T18:06:00Z", now), ["Apr 14", "14 avr."]);
  assert.deepEqual(format(t, "2025-12-22T18:06:00Z", now), ["Dec 22, 2025", "22 déc. 2025"]);
});

test("days start at midnight in Montreal, not where the server or visitor is", (t) => {
  const justBefore = "2026-12-22T04:59:00Z"; // 23:59 on the 21st
  const midnight = "2026-12-22T05:00:00Z";
  assert.match(format(t, justBefore, "2026-12-22T04:59:30Z")[0], /^today/);
  assert.match(format(t, justBefore, midnight)[0], /^yesterday/);
  assert.match(format(t, midnight, "2026-12-23T04:59:00Z")[0], /^today/);
  assert.equal(format(t, justBefore, "2026-12-23T05:00:00Z")[0], "Dec 21");
  // New Year's Eve, seen on January 1
  assert.match(format(t, "2027-01-01T01:00:00Z", "2027-01-01T06:00:00Z")[0], /^yesterday 8:00/);
  assert.equal(format(t, "2026-12-30T17:00:00Z", "2027-01-01T06:00:00Z")[0], "Dec 30, 2026");
});

test("only says the day if the city doesn't say the time, which is then midnight", (t) => {
  const now = "2026-12-22T17:00:00Z";
  assert.deepEqual(format(t, "2026-12-22T05:00:00Z", now), ["today", "aujourd'hui"]);
  assert.deepEqual(format(t, "2026-12-21T05:00:00Z", now), ["yesterday", "hier"]);
  assert.deepEqual(format(t, "2026-12-20T05:00:00Z", now), ["Dec 20", "20 déc."]);
  assert.deepEqual(format(t, "2026-07-02T04:00:00Z", "2026-07-02T17:00:00Z")[0], "today"); // Summer time
  assert.match(format(t, "2026-12-22T05:01:00Z", now)[0], /^today 12:01/);

  body.innerHTML = updatedTimeHtml({ ...RINK, lastUpdated: "2026-12-22T05:00:00Z" }, EN, {
    capitalizeFirst: true,
  });
  const time = body.querySelector("time");
  assert.equal(time?.getAttribute("data-full"), "December 22, 2026", "Nor when it is pressed");
});

test("shows the city's own text if the date can't be read", () => {
  for (const lastUpdated of [null, "nonsense"]) {
    const rink = { ...RINK, lastUpdated, lastUpdatedRaw: "4 brumaire <b>" };
    assert.equal(formatUpdated(rink, FR), "4 brumaire <b>");
    assert.equal(updatedTimeHtml(rink, FR, { capitalizeFirst: true }), "4 brumaire &lt;b&gt;");
  }
});

test("has the full date and time ready for hovering and tapping", (t) => {
  setNow(t, SAVED_ON);
  const rink = { ...RINK, lastUpdated: "2026-12-22T15:06:00.000Z" };
  body.innerHTML = updatedTimeHtml(rink, FR, { capitalizeFirst: true });
  const time = body.querySelector("time.updated-time");
  assert.ok(time);
  assert.equal(time.getAttribute("datetime"), rink.lastUpdated);
  assert.match(time.textContent, /^Aujourd'hui 10/);
  assert.equal(time.getAttribute("data-short"), time.textContent);
  assert.match(time.getAttribute("data-full") ?? "", /22 décembre 2026/);
  assert.equal(time.getAttribute("title"), time.getAttribute("data-full"));
});

test("says how far away something is", () => {
  const format = (km: number) =>
    [EN, FR].map((t) => formatDistance(km, t).replace(/\s/g, " ")).join(" / ");
  assert.equal(format(0), "0.1 km / 0,1 km", "Never nothing");
  assert.equal(format(0.52), "0.5 km / 0,5 km");
  assert.equal(format(2), "2.0 km / 2,0 km");
  assert.equal(format(9.94), "9.9 km / 9,9 km");
  assert.equal(format(9.96), "10 km / 10 km");
  assert.equal(format(12.4), "12 km / 12 km");
  assert.match(formatDistance(2, FR), /^\S+$|\u00a0|\u202f/, "Stays on one line");
});

interface ListState {
  readonly language?: typeof EN;
  readonly searchTerm?: string;
  readonly showOpenOnly?: boolean;
  readonly userLocation?: { readonly lat: number; readonly lng: number } | null;
}

/** Shows rinks in the list, and gets a text from each card, or null for cards that don't have it */
function readCards(
  rinks: readonly Rink[],
  selector: string,
  { language = EN, searchTerm = "", showOpenOnly = false, userLocation = null }: ListState = {}
): readonly (string | null)[] {
  const filters = {
    showMultipleRinks: false,
    lastUpdatedFilter: "all",
    includeUndated: false,
  } as const;
  const shown = filterRinks(
    rinks,
    { ...filters, searchTerm, showOpenOnly },
    createSearchIndex(rinks)
  );
  body.innerHTML = rinksListHtml(shown, language, { allRinks: rinks, searchTerm, userLocation });
  return [...body.querySelectorAll(".rink")].map(
    (card) => card.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() ?? null
  );
}

/** Makes a park with an open or closed rink for each value */
function makePark(name: string, lat: number, areOpen: readonly boolean[]): readonly Rink[] {
  return areOpen.map((isOpen, index) => ({
    ...RINK,
    ...{ name, lat, lng: -73.6, isOpen, address: `${name} street`, type: `Ice ${index + 1}` },
  }));
}

test("the list has one card per park, which counts its open rinks if there are several", () => {
  const rinks = [
    ...makePark("A", 45.51, [true]),
    ...makePark("B", 45.52, [true, true]),
    ...makePark("C", 45.53, [false, true, true]),
    ...makePark("D", 45.54, [false, true]),
    ...makePark("E", 45.55, [false]),
    ...makePark("F", 45.56, [false, false]),
  ];
  const status = ".rink-status";
  assert.deepEqual(readCards(rinks, ".rink-name"), ["A", "B", "C", "D", "E", "F"]);
  assert.deepEqual(readCards(rinks, status), [
    ...["Open", "2/2 open", "2/3 open", "1/2 open", "Closed", "0/2 open"],
  ]);
  assert.deepEqual(readCards(rinks, status, { language: FR }), [
    ...["Ouverte", "2/2 ouvertes", "2/3 ouvertes", "1/2 ouverte", "Fermée", "0/2 ouverte"],
  ]);
  assert.equal(body.querySelectorAll(".rink.open .rink-status.open").length, 4, "Like the dots");
  assert.equal(body.querySelectorAll(".rink-status.open").length, 4);
  assert.doesNotMatch(body.textContent, /Ice/, "The types are in the park's details");

  // Filters choose the parks, but don't hide that a park has other rinks
  assert.deepEqual(readCards(rinks, status, { showOpenOnly: true }), [
    ...["Open", "2/2 open", "2/3 open", "1/2 open"],
  ]);
  assert.deepEqual(readCards(rinks, status, { searchTerm: "ice 3" }), ["2/3 open"]);
});

test("a card has its park's latest update, and the name that was searched", () => {
  const [first, second] = makePark("Parc X", 45.5, [true, true]);
  assert.ok(first && second);
  const rinks = [
    { ...first, lastUpdated: "2025-01-02T17:00:00.000Z" },
    {
      ...second,
      name: "Patinoire réfrigérée",
      hyperlink: `${second.hyperlink}-refrigeree`,
      lastUpdated: "2025-03-04T17:00:00.000Z",
    },
  ];
  assert.deepEqual(readCards(rinks, ".rink-meta"), ["Parc X street, Montréal · Mar 4, 2025"]);
  assert.deepEqual(readCards(rinks, ".rink-name"), ["Parc X"]);
  assert.deepEqual(readCards(rinks, ".rink-name", { searchTerm: "refrigeree" }), [
    "Patinoire réfrigérée",
  ]);

  const elsewhere = { ...first, city: "Pointe-Claire", lastUpdated: "2025-01-02T17:00:00.000Z" };
  assert.deepEqual(readCards([elsewhere], ".rink-meta"), [
    "Parc X street, Pointe-Claire · Jan 2, 2025",
  ]);
  assert.deepEqual(readCards([elsewhere], ".highlight", { searchTerm: "pointe claire" }), [
    "Pointe-Claire",
  ]);
});

test("rinks without coordinates link to the city's page, together if they share it", () => {
  const { lat: _lat, lng: _lng, ...rink } = RINK;
  const rinks = [
    { ...rink, hyperlink: "https://montreal.ca/a", isOpen: true },
    { ...rink, hyperlink: "https://montreal.ca/a", isOpen: false },
    { ...rink, hyperlink: "https://montreal.ca/b", isOpen: false },
  ];
  assert.deepEqual(readCards(rinks, ".rink-status"), ["1/2 open", "Closed"]);
  assert.deepEqual(
    [...body.querySelectorAll(".rink-name a")].map((link) => link.getAttribute("href")),
    ["https://montreal.ca/a", "https://montreal.ca/b"]
  );
});

test("the list only shows distances once the visitor's location is known", () => {
  const { lat: _lat, lng: _lng, ...nowhere } = { ...RINK, isOpen: false };
  const rinks = [...makePark("A", 45.5, [true]), nowhere];
  const distance = ".rink-distance";
  assert.deepEqual(readCards(rinks, distance), [null, null]);
  const userLocation = { lat: 45.51, lng: -73.6 };
  assert.deepEqual(readCards(rinks, distance, { userLocation }), ["1.1 km", null]);
});

test("a park's details say everything about its rinks", (t) => {
  setNow(t, SAVED_ON);
  const lastUpdated = new Date(SAVED_ON.getTime() - DAY_MS).toISOString();
  const at = (lat: number, changes: Partial<Rink>): Rink => ({
    ...RINK,
    lat,
    lng: -73.6,
    lastUpdated,
    ...changes,
  });
  const park = [
    at(45.5, { name: "Parc <A>", address: "1 rue B", isOpen: false, type: "Glace 1" }),
    at(45.5, { name: "Parc <A>", isOpen: true, type: "Glace 2", iceCondition: "Lisse <b>" }),
  ];
  const near = [
    at(45.51, { name: "Parc C", isOpen: false, type: "Glace 1" }),
    at(45.51, { name: "Parc C", isOpen: true, type: "Glace 1" }),
  ];
  const places = [{ key: "c", rinks: near, shownRink: near[0] ?? null, distance: 1.23 }];
  const show = (
    language: typeof EN,
    userLocation: { lat: number; lng: number } | null,
    nearby = { places, hiddenRinkCount: 0 }
  ) => {
    body.innerHTML = parkDetailsHtml(park, language, { userLocation, nearby });
    return (selector: string) =>
      [...body.querySelectorAll(selector)].map((e) => e.textContent.replace(/\s+/g, " ").trim());
  };
  const english = show(EN, { lat: 45.51, lng: -73.6 });
  assert.deepEqual(english(".park-name"), ["Parc <A>"]);
  assert.deepEqual(english(".park-address"), ["1 rue B, Montréal · 1.1 km"]);
  assert.deepEqual(english(".park-rinks li"), ["Glace 1Closed", "Glace 2Lisse <b>Open"]);
  assert.deepEqual(english(".ice-condition"), ["Lisse <b>"], "Only if it is known");
  assert.match(english(".park-updated")[0] ?? "", /^Status updated by the city \S/);
  assert.deepEqual(english(".nearby h3"), ["Rinks near Parc <A>"]);
  assert.match(english(".nearby .rink")[0] ?? "", /^Parc C 1\/2 open 1\.2 km from here · /);

  t.mock.timers.setTime(SAVED_ON.getTime() + 1.5 * DAY_MS);
  assert.match(show(EN, null)(".park-updated")[0] ?? "", / by the city on \w+ \d+$/);
  assert.match(show(FR, null)(".park-updated")[0] ?? "", / par la Ville le \d+ \S+$/);

  const french = show(FR, null);
  assert.deepEqual(french(".all-rinks"), ["Patinoires"]);
  assert.deepEqual(french(".park-address"), ["1 rue B, Montréal"]);
  assert.match(french(".nearby .rink")[0] ?? "", /1,2 km d'ici/);

  // Rinks that the filters hide
  assert.deepEqual(french(".no-matches"), []);
  assert.deepEqual(show(EN, null, { places, hiddenRinkCount: 1 })(".no-matches"), [
    "Show 1 hidden rink",
  ]);
  assert.deepEqual(show(EN, null, { places: [], hiddenRinkCount: 7 })(".no-matches"), [
    "No matches with your filters on.Show 7 hidden rinks",
  ]);
});

test("a rink that the city gives no date for says so in its details, but not in the list", () => {
  const [dated, undated] = makePark("A", 45.5, [true, true]).map((rink, index) => ({
    ...rink,
    ...(index === 0
      ? { lastUpdated: "2025-01-02T17:00:00.000Z" }
      : { lastUpdatedRaw: "", lastUpdated: null }),
  }));
  assert.ok(dated && undated);
  assert.deepEqual(readCards([undated], ".rink-meta"), ["A street, Montréal"]);
  const show = (rinks: readonly Rink[], language: typeof EN) => {
    const places = [{ key: "a", rinks: [undated], shownRink: undated, distance: 1.23 }];
    const nearby = { places, hiddenRinkCount: 0 };
    body.innerHTML = parkDetailsHtml(rinks, language, { userLocation: null, nearby });
    return body.querySelector(".park-updated")?.textContent;
  };
  assert.equal(show([undated], FR), "Heure de mise à jour du statut inconnue");
  assert.equal(show([undated], EN), "Status update time unknown");
  assert.match(
    body.querySelector(".nearby .rink-meta")?.textContent ?? "",
    /^\s*1\.2\skm from here\s*$/
  );
  assert.match(show([undated, dated], EN) ?? "", /since January 2, 2025/);
});

test("an open rink's date stands out after 3 days without an update", (t) => {
  const NOW = "2026-12-28T17:00:00.000Z";
  setNow(t, NOW);
  /** Shows a park in the list and by itself. Every rink is open or closed, and was updated some days ago. */
  const show = (rinks: readonly (readonly [isOpen: boolean, days: number])[], language = EN) => {
    const park = makePark(
      "A",
      45.5,
      rinks.map(([isOpen]) => isOpen)
    ).map((rink, index) => ({
      ...rink,
      lastUpdated: new Date(Date.parse(NOW) - (rinks[index]?.[1] ?? NaN) * DAY_MS).toISOString(),
    }));
    const [card] = readCards(park, ".rink-meta", { language });
    const label = body.querySelector(".old-update svg")?.getAttribute("aria-label");
    body.innerHTML = parkDetailsHtml(park, language, {
      userLocation: null,
      nearby: { places: [], hiddenRinkCount: 0 },
    });
    const details = body.querySelector(".park-updated");
    const text = details?.textContent.replace(/\s+/g, " ").trim();
    assert.equal(details?.classList.contains("old"), label !== undefined, "The same in both");
    return [card, label, text];
  };

  assert.deepEqual(show([[true, 12]]), [
    ...[
      "A street, Montréal · Dec 16",
      "Status not updated since",
      "Status not updated since December 16",
    ],
  ]);
  assert.deepEqual(show([[true, 12]], FR), [
    "A street, Montréal · 16 déc.",
    "Aucune mise à jour du statut depuis le",
    "Aucune mise à jour du statut depuis le 16 décembre",
  ]);
  assert.equal(show([[true, 3.01]])[2], "Status not updated since December 25");
  assert.equal(show([[true, 400]])[2], "Status not updated since November 23, 2025");

  // Recent ones, and closed rinks, for which an old date means nothing
  const onDec25 = [
    "A street, Montréal · Dec 25",
    undefined,
    "Status updated by the city on Dec 25",
  ];
  assert.deepEqual(show([[true, 2.99]]), onDec25);
  assert.equal(show([[false, 12]])[2], "Status updated by the city on Dec 16");

  // Another rink's update doesn't say anything about the open one
  assert.deepEqual(
    show([
      [false, 2.99],
      [true, 12],
    ]).slice(0, 2),
    [...["A street, Montréal · Dec 16", "Status not updated since"]]
  );
  assert.deepEqual(
    show([
      [true, 2.99],
      [false, 12],
    ]),
    onDec25
  );
});

test("the city's data can't add HTML to the page", () => {
  const attack = `<img src=x onerror="alert('hi')"> & co`;
  assert.equal(
    escapeHtml(attack),
    "&lt;img src=x onerror=&quot;alert(&#39;hi&#39;)&quot;&gt; &amp; co"
  );
  for (const searchTerm of ["", "img", "<", "&", "amp", "quot", '"']) {
    body.innerHTML = highlightText(attack, searchTerm);
    assert.equal(body.querySelector("img"), null, searchTerm);
    assert.equal(body.textContent, attack, searchTerm);
  }
});

test("highlights what was searched, however it was typed", () => {
  const mark = (text: string) => `<span class="highlight">${text}</span>`;
  assert.equal(highlightText("Parc François-Perrault", ""), "Parc François-Perrault");
  assert.equal(
    highlightText("Parc François-Perrault", "francois perrault"),
    `Parc ${mark("François-Perrault")}`
  );
  assert.equal(highlightText("Parc du Parc", "PARC"), `${mark("Parc")} du ${mark("Parc")}`);
  assert.equal(highlightText("aaaa", "aa"), mark("aa") + mark("aa"));
  assert.equal(highlightText("Parc Jarry", "laval"), "Parc Jarry");
  assert.equal(highlightText("Rue d'Hibernia", "d’h"), `Rue ${mark("d&#39;H")}ibernia`);

  // Words that miss their last letters
  const partial = `${mark("Point")}e-${mark("Cl")}aire`;
  assert.equal(highlightText("Pointe-Claire", "point cl"), partial);
  assert.equal(highlightText("À Pointe-Claire", "Point-Cl "), `À ${partial}`);
  assert.equal(highlightText("Pointe-Claire", "point "), `${mark("Point")}e-Claire`);
});

test("highlighting never changes the text itself", () => {
  for (const { name, address } of savedRinks.fr) {
    for (const searchTerm of ["e", "parc", "saint", "-", "1", "par sai", name.slice(2, 6)]) {
      for (const text of [name, address]) {
        body.innerHTML = highlightText(text, searchTerm);
        assert.equal(body.textContent, text.normalize());
      }
    }
  }
});
