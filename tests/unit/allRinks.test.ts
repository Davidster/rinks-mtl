import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { CityUnreachableError } from "../../src/parsers/cityPage.js";
import { combineRinkStores, type AllRinks, type RinkSource } from "../../src/services/allRinks.js";
import { createRinkStore, type RinksByLanguage } from "../../src/services/rinkStore.js";
import { hideLogs } from "./fakeCity.js";

hideLogs();

const MINUTE_MS = 60 * 1000;

function makeRinks(source: string, name: string): RinksByLanguage {
  const rink = {
    ...{ type: "Patinoire", iceStatus: "Ouvert", isOpen: true, lastUpdatedRaw: "" },
    ...{ lastUpdated: null, name, hyperlink: "", address: "", city: source, source },
  };
  return { en: [{ ...rink, type: "Rink" }], fr: [rink] };
}

type Answer = RinksByLanguage | Error | Promise<RinksByLanguage>;

function setUp(t: TestContext): {
  readonly all: AllRinks;
  /** What the sources answer. An error makes the refresh fail. */
  readonly answers: { main: Answer; other: Answer };
  readonly wait: (minutes: number) => Promise<void>;
  readonly getNames: () => readonly string[] | undefined;
} {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: new Date("2026-01-10T12:00:00Z") });
  const answers: { main: Answer; other: Answer } = {
    main: makeRinks("main", "A"),
    other: makeRinks("other", "B"),
  };
  const createSource = (source: keyof typeof answers): RinkSource => ({
    source,
    name: source.toUpperCase(),
    store: createRinkStore(async () => {
      const answer = await answers[source];
      if (answer instanceof Error) {
        throw answer;
      }
      return answer;
    }),
  });
  const all = combineRinkStores(createSource("main"), [createSource("other")]);
  return {
    all,
    answers,
    wait: async (minutes) => {
      for (let minute = 0; minute < minutes; minute++) {
        t.mock.timers.tick(MINUTE_MS);
        await nextTurn();
      }
    },
    getNames: () => all.getRinks()?.fr.map(({ name }) => name),
  };
}

test("has the rinks of every source, in both languages", async (t) => {
  const { all } = setUp(t);
  assert.equal(all.getRinks(), null);
  assert.deepEqual(all.getStatus(), {
    ...{ version: null, ageMs: null, isCityDown: false, sources: [] },
  });

  await all.start();
  const [main, other] = [makeRinks("main", "A"), makeRinks("other", "B")];
  assert.deepEqual(all.getRinks(), {
    en: [...main.en, ...other.en],
    fr: [...main.fr, ...other.fr],
  });
  assert.ok(all.hasAll());
});

test("a source that is down keeps its old rinks, and the others stay fresh", async (t) => {
  const { all, answers, wait, getNames } = setUp(t);
  await all.start();
  all.subscribe(() => undefined);
  answers.other = new CityUnreachableError("Down");
  answers.main = makeRinks("main", "A2");
  await wait(10);
  assert.deepEqual(getNames(), ["A2", "B"]);
  assert.equal(all.getStatus().ageMs, 0);
  assert.equal(all.getStatus().isCityDown, false, "Not all of them are");
  assert.deepEqual(all.getStatus().sources, [
    { source: "main", name: "MAIN", ageMs: 0, isCityDown: false },
    { source: "other", name: "OTHER", ageMs: 10 * MINUTE_MS, isCityDown: true },
  ]);

  answers.main = new CityUnreachableError("Down too");
  await wait(10);
  assert.deepEqual(getNames(), ["A2", "B"]);
  assert.equal(all.getStatus().ageMs, 10 * MINUTE_MS);
  assert.equal(all.getStatus().isCityDown, true);
});

test("pages are told when any source changes, until they leave", async (t) => {
  const { all, answers, wait } = setUp(t);
  await all.start();
  const versions = new Set([all.getStatus().version]);
  let count = 0;
  const leave = all.subscribe(() => count++);
  await wait(10);
  assert.equal(count, 2);
  versions.add(all.getStatus().version);
  assert.equal(versions.size, 1, "Nothing changed yet");

  answers.main = makeRinks("main", "A2");
  await wait(10);
  versions.add(all.getStatus().version);
  answers.other = makeRinks("other", "B2");
  await wait(10);
  versions.add(all.getStatus().version);
  assert.equal(versions.size, 3);

  leave();
  count = 0;
  await wait(60);
  assert.equal(count, 0);
});

test("a source that has no rinks yet doesn't hide the others, but is missed", async (t) => {
  const { all, answers, wait, getNames } = setUp(t);
  answers.other = new CityUnreachableError("Down");
  await all.start();
  assert.deepEqual(getNames(), ["A"]);
  assert.notEqual(all.getStatus().version, null);
  assert.equal(all.hasAll(), false);
  assert.deepEqual(
    all.getStatus().sources.map(({ source }) => source),
    ["main"]
  );
  const { version } = all.getStatus();

  answers.other = makeRinks("other", "B");
  await wait(1);
  assert.deepEqual(getNames(), ["A", "B"]);
  assert.ok(all.hasAll());
  assert.notEqual(all.getStatus().version, version);
});

test("a new version waits for every source, but not forever for a small one", async (t) => {
  const { all, answers, wait } = setUp(t);
  answers.other = new Promise(() => undefined); // Never answers
  void all.start();
  await wait(1);
  assert.equal(all.isReady(), false);
  await wait(1);
  assert.equal(all.isReady(), true);
});

test("a new version never goes live without the main source", async (t) => {
  const { all, answers, wait } = setUp(t);
  answers.main = new CityUnreachableError("Down");
  await all.start();
  await wait(5);
  assert.equal(all.isReady(), false);
  answers.main = makeRinks("main", "A");
  await wait(30);
  assert.equal(all.isReady(), true);
});
