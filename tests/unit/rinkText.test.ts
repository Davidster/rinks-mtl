import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import savedRinks from "../data/rinks.json" with { type: "json" };
import type { Rink } from "../../src/public/rinkFilters.js";
import {
  escapeHtml,
  formatUpdated,
  highlightText,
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
});

test("highlighting never changes the text itself", () => {
  for (const { name, address } of savedRinks.fr) {
    for (const searchTerm of ["e", "parc", "saint", "-", "1", name.slice(2, 6)]) {
      for (const text of [name, address]) {
        body.innerHTML = highlightText(text, searchTerm);
        assert.equal(body.textContent, text.normalize());
      }
    }
  }
});
