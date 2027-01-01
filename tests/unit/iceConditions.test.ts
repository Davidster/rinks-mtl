import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { beforeEach, test, type TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { parseIceConditions } from "../../src/parsers/montrealRinks.js";
import { createIceConditions } from "../../src/services/iceConditions.js";
import type { RinksByLanguage } from "../../src/services/rinkStore.js";
import type { Rink } from "../../src/types/rink.js";
import { hideLogs, ignoreRobotsTxt, parkPage, parkRinkHtml, useParkPositions } from "./fakeCity.js";

hideLogs();
ignoreRobotsTxt();

const MINUTE_MS = 60 * 1000;
const UPDATED = "5\u00a0mars à 11\u00a0h\u00a030";
const LATER = "5\u00a0mars à 15\u00a0h\u00a000";

beforeEach(() => {
  useParkPositions({}); // Moves to a temporary folder
  rmSync("ice_conditions.json", { force: true });
});

/** Makes a rink like the listing's, which matches the one from parkRinkHtml */
function makeRink(park: string, changes: Partial<Rink> = {}): Rink {
  return {
    type: "Patinoire avec bandes",
    iceStatus: "Ouvert",
    lastUpdatedRaw: UPDATED,
    lastUpdated: null,
    isOpen: true,
    name: park,
    hyperlink: park,
    address: "",
    city: "Montréal",
    source: "montreal",
    ...changes,
  };
}

function inFrench(...fr: readonly Rink[]): RinksByLanguage {
  return { en: [], fr };
}

function getConditions({ fr }: RinksByLanguage): readonly (string | undefined)[] {
  return fr.map((rink) => rink.iceCondition);
}

type Answer = string | Error | Promise<string>;

/** Replaces the clock and the city's pages until the test ends. The pages can change. */
function fakePages(
  t: TestContext,
  pages: Record<string, Answer>
): {
  readonly requests: string[];
  readonly pages: Record<string, Answer>;
  /** Gets how many pages were requested at the same time, at most */
  readonly getMostAtOnce: () => number;
} {
  const requests: string[] = [];
  let count = 0;
  let mostAtOnce = 0;
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: new Date("2026-03-05T17:00:00Z") });
  t.mock.method(globalThis, "fetch", async (url: string) => {
    requests.push(url);
    mostAtOnce = Math.max(mostAtOnce, ++count);
    const page = await (pages[url] ?? new Error("No such page"));
    count--;
    if (page instanceof Error) {
      throw page;
    }
    return new Response(page);
  });
  return { requests, pages, getMostAtOnce: () => mostAtOnce };
}

const neverMore = (): void => assert.fail("There was nothing left to read");

test("reads the condition on the city's saved page, which also has ski trails", () => {
  const html = readFileSync(new URL("../data/park-fr.html", import.meta.url), "utf8");
  const conditions = parseIceConditions(html, true);
  assert.deepEqual(
    conditions.filter(({ type }) => type.startsWith("Patinoire")),
    [
      {
        type: "Patinoire réfrigérée",
        condition: "Déblayée et resurfacée",
        lastUpdatedRaw: "27\u00a0décembre à 10\u00a0h\u00a034",
        isOpen: true,
      },
    ]
  );
  assert.ok(conditions.length > 5);
});

test("reads English pages, and those that don't say the condition", () => {
  const updated = "Last updated March 5 - 11:30 am";
  const items = [
    parkRinkHtml({ condition: "Cleared &amp; watered", updated, badge: "Open" }),
    parkRinkHtml({ condition: null, updated, badge: "Closed" }),
  ];
  const [open, closed] = parseIceConditions(parkPage(items), false);
  const rink = { type: "Patinoire avec bandes", lastUpdatedRaw: "March 5 - 11:30 am" };
  assert.deepEqual(open, { ...rink, condition: "Cleared & watered", isOpen: true });
  assert.deepEqual(closed, { ...rink, condition: "", isOpen: false });
  assert.deepEqual(parseIceConditions("<html>New design</html>", false), []);
});

test("reads a page again right away when the listing says that something changed", async (t) => {
  const { requests, pages } = fakePages(t, {
    a: parkPage([parkRinkHtml()]),
    b: parkPage([parkRinkHtml({ condition: null })]),
  });
  const conditions = createIceConditions(neverMore);
  const rinks = inFrench(makeRink("a"), makeRink("b"));
  assert.deepEqual(conditions.addKnown(rinks), rinks);
  assert.deepEqual(getConditions(await conditions.addAll(rinks)), [
    "Déblayée et resurfacée",
    undefined,
  ]);
  await conditions.addAll(rinks);
  assert.deepEqual(requests, ["a", "b"]);

  // A new date
  pages.a = parkPage([
    parkRinkHtml({
      condition: "Arrosée",
      updated: "Mis à jour le 5&nbsp;mars à 15&nbsp;h&nbsp;00",
    }),
  ]);
  const updated = inFrench(makeRink("a", { lastUpdatedRaw: LATER }), makeRink("b"));
  assert.deepEqual(getConditions(conditions.addKnown(updated)), [undefined, undefined], "Too old");
  assert.deepEqual(getConditions(await conditions.addAll(updated)), ["Arrosée", undefined]);
  assert.deepEqual(requests, ["a", "b", "a"]);

  // It remembers them when the server starts again
  const restarted = createIceConditions(neverMore);
  assert.deepEqual(getConditions(await restarted.addAll(updated)), ["Arrosée", undefined]);
  assert.equal(requests.length, 3);
});

test("finds out when the city changes a condition without a new date", async (t) => {
  const { requests, pages } = fakePages(t, {
    open: parkPage([parkRinkHtml()]),
    closed: parkPage([parkRinkHtml({ condition: "Travaux en cours", badge: "Fermé" })]),
  });
  const warnings: string[] = [];
  t.mock.method(console, "warn", (line: string) => warnings.push(line));
  const conditions = createIceConditions(neverMore);
  const rinks = inFrench(makeRink("open"), makeRink("closed", { isOpen: false }));
  await conditions.addAll(rinks);
  pages.open = parkPage([parkRinkHtml({ condition: "Enneigée" })]);
  pages.closed = parkPage([parkRinkHtml({ condition: "Bris matériel", badge: "Fermé" })]);

  t.mock.timers.tick(50 * MINUTE_MS);
  await conditions.addAll(rinks);
  assert.deepEqual(requests, ["open", "closed"], "Not all the time");
  t.mock.timers.tick(10 * MINUTE_MS);
  const afterHour = await conditions.addAll(rinks);
  assert.deepEqual(getConditions(afterHour), ["Enneigée", "Travaux en cours"]);
  assert.deepEqual(requests, ["open", "closed", "open"]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /open .*without a new date/);

  t.mock.timers.tick(23 * 60 * MINUTE_MS);
  const afterDay = await conditions.addAll(rinks);
  assert.deepEqual(getConditions(afterDay), ["Enneigée", "Bris matériel"]);
});

test("gives each rink of a park its own condition", async (t) => {
  fakePages(t, {
    a: parkPage([
      parkRinkHtml({ type: "Anneau", condition: "Arrosée" }),
      parkRinkHtml({ condition: "Déblayée" }),
      parkRinkHtml({ condition: "Resurfacée" }),
      parkRinkHtml({ condition: "Travaux en cours", badge: "Fermé" }),
    ]),
  });
  const rinks = inFrench(
    makeRink("a", { isOpen: false }),
    makeRink("a"),
    makeRink("a"), // Looks the same as the one before
    makeRink("a", { type: "Anneau" })
  );
  const added = await createIceConditions(neverMore).addAll(rinks);
  assert.deepEqual(getConditions(added), ["Travaux en cours", "Déblayée", "Resurfacée", "Arrosée"]);
});

test("doesn't wait more than 3 seconds, starts with open rinks, and adds the rest later", async (t) => {
  let finish: (page: string) => void = () => undefined;
  const parks = Array.from({ length: 30 }, (_, index) => `park ${index}`);
  const { requests, getMostAtOnce } = fakePages(t, {
    ...Object.fromEntries(
      parks.map((park) => [park, parkPage([parkRinkHtml({ badge: "Fermé" })])])
    ),
    open: parkPage([parkRinkHtml()]),
    slow: new Promise((resolve) => (finish = resolve)),
  });
  let moreCount = 0;
  const conditions = createIceConditions(() => moreCount++);
  const closed = parks.map((park) => makeRink(park, { isOpen: false }));
  const rinks = inFrench(...closed, makeRink("slow"), makeRink("open"));

  let isDone = false;
  const adding = conditions.addAll(rinks).finally(() => (isDone = true));
  await nextTurn();
  t.mock.timers.tick(2999);
  await nextTurn();
  assert.equal(isDone, false);
  t.mock.timers.tick(1);
  const added = await adding;
  assert.equal(getMostAtOnce(), 10);
  assert.equal(requests.length, 32, "A slow page doesn't hold up the others");
  assert.deepEqual(requests.slice(0, 2), ["slow", "open"]);
  assert.deepEqual(getConditions(added).slice(-2), [undefined, "Déblayée et resurfacée"]);
  assert.equal(moreCount, 0);
  assert.equal(conditions.isReady(), false);

  finish(parkPage([parkRinkHtml({ condition: "Arrosée" })]));
  for (let i = 0; i < 100 && moreCount === 0; i++) {
    await nextTurn();
  }
  assert.equal(moreCount, 1);
  assert.equal(conditions.isReady(), true);
  assert.equal(requests.length, 32);
  const all = getConditions(conditions.addKnown(added));
  assert.ok(all.every((condition) => condition !== undefined));
  assert.equal(all.at(-2), "Arrosée");
});

test("is ready after 2 minutes even if the city is slow, so that new versions can go live", async (t) => {
  fakePages(t, { slow: new Promise(() => undefined) });
  const conditions = createIceConditions(neverMore);
  t.mock.timers.tick(10 * MINUTE_MS);
  assert.equal(conditions.isReady(), false, "There are no rinks yet");
  const adding = conditions.addAll(inFrench(makeRink("slow")));
  t.mock.timers.tick(2 * MINUTE_MS - 1);
  await adding;
  assert.equal(conditions.isReady(), false);
  t.mock.timers.tick(1);
  assert.equal(conditions.isReady(), true);
});

test("keeps what it knows if a page fails, and tries it less and less often", async (t) => {
  const { requests, pages } = fakePages(t, {
    a: parkPage([parkRinkHtml(), parkRinkHtml({ type: "Anneau", condition: "Arrosée" })]),
  });
  const conditions = createIceConditions(neverMore);
  await conditions.addAll(inFrench(makeRink("a"), makeRink("a", { type: "Anneau" })));
  const changed = inFrench(
    makeRink("a", { lastUpdatedRaw: LATER }),
    makeRink("a", { type: "Anneau" })
  );

  /** Refreshes every 10 minutes, and gets after how many minutes the page was read */
  const refreshFor = async (minutes: number): Promise<readonly number[]> => {
    const readAfter: number[] = [];
    for (let minute = 0; minute < minutes; minute += 10) {
      const count = requests.length;
      const added = await conditions.addAll(changed);
      assert.deepEqual(getConditions(added), [undefined, "Arrosée"]);
      if (requests.length > count) {
        readAfter.push(minute);
      }
      t.mock.timers.tick(10 * MINUTE_MS);
    }
    return readAfter;
  };
  pages.a = new TypeError("fetch failed");
  assert.deepEqual(await refreshFor(140), [0, 10, 20, 40, 80]);

  // The page works again, but is behind the listing
  pages.a = parkPage([parkRinkHtml(), parkRinkHtml({ type: "Anneau", condition: "Arrosée" })]);
  assert.deepEqual(await refreshFor(120), [0, 60]);

  pages.a = parkPage([
    parkRinkHtml({ updated: "Mis à jour le 5&nbsp;mars à 15&nbsp;h&nbsp;00" }),
    parkRinkHtml({ type: "Anneau", condition: "Arrosée" }),
  ]);
  const added = await conditions.addAll(changed);
  assert.deepEqual(getConditions(added), ["Déblayée et resurfacée", "Arrosée"]);
});
