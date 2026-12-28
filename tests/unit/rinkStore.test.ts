import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { CityUnreachableError } from "../../src/parsers/montrealRinks.js";
import {
  createRinkStore,
  type RinksByLanguage,
  type RinkStore,
} from "../../src/services/rinkStore.js";
import { hideLogs } from "./fakeCity.js";

hideLogs();

const MINUTE_MS = 60 * 1000;

function makeRinks(name: string): RinksByLanguage {
  const rink = {
    type: "Patinoire avec bandes",
    iceStatus: "Ouvert",
    lastUpdatedRaw: "",
    lastUpdated: null,
    isOpen: true,
    name,
    hyperlink: "",
    address: "",
    city: "Montréal",
    source: "montreal",
  };
  return { en: [rink], fr: [rink] };
}

interface Setup {
  readonly store: RinkStore;
  /** What the city answers. An error makes the refresh fail. */
  readonly city: { answer: RinksByLanguage | Error | Promise<RinksByLanguage>; count: number };
  /** Lets some minutes pass, one by one */
  readonly wait: (minutes: number) => Promise<void>;
}

function setUp(t: TestContext): Setup {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: new Date("2026-01-10T12:00:00Z") });
  const city: Setup["city"] = { answer: makeRinks("A"), count: 0 };
  const store = createRinkStore(async () => {
    city.count++;
    await Promise.resolve();
    if (city.answer instanceof Error) {
      throw city.answer;
    }
    return city.answer;
  });
  return {
    store,
    city,
    wait: async (minutes) => {
      for (let minute = 0; minute < minutes; minute++) {
        t.mock.timers.tick(MINUTE_MS);
        await nextTurn();
      }
    },
  };
}

test("does nothing until it is needed, and loads once for everyone", async (t) => {
  const { store, city, wait } = setUp(t);
  await wait(120);
  assert.equal(city.count, 0);
  assert.equal(store.getRinks(), null);
  assert.deepEqual(store.getStatus(), { version: null, ageMs: null, isCityDown: false });

  await Promise.all([store.start(), store.start(), store.start()]);
  store.subscribe(() => undefined);
  await wait(1);
  assert.equal(city.count, 1);
  assert.deepEqual(store.getRinks(), makeRinks("A"));
});

test("refreshes every hour, or every 10 minutes while someone is there", async (t) => {
  const { store, city, wait } = setUp(t);
  await store.start();
  await wait(59);
  assert.equal(city.count, 1);
  await wait(1);
  assert.equal(city.count, 2);

  // Someone arrives when the copy is 5 minutes old, which is fine for now
  await wait(5);
  const leave = store.subscribe(() => undefined);
  const leaveToo = store.subscribe(() => undefined);
  await wait(4);
  assert.equal(city.count, 2);
  await wait(1);
  assert.equal(city.count, 3);
  await wait(30);
  assert.equal(city.count, 6);

  leave();
  await wait(10);
  assert.equal(city.count, 7, "The other one is still there");
  leaveToo();
  await wait(59);
  assert.equal(city.count, 7);
  await wait(1);
  assert.equal(city.count, 8);
});

test("refreshes right away when someone finds an old copy, which they get in the meantime", async (t) => {
  const { store, city, wait } = setUp(t);
  await store.start();
  await wait(30);
  const { version } = store.getStatus();

  let isRefreshed = false;
  let finish: (rinks: RinksByLanguage) => void = () => undefined;
  city.answer = new Promise((resolve) => (finish = resolve));
  store.subscribe(() => (isRefreshed = true));
  t.mock.timers.tick(0);
  await nextTurn();
  assert.equal(city.count, 2);
  assert.deepEqual(store.getRinks(), makeRinks("A"));
  assert.equal(store.getStatus().ageMs, 30 * MINUTE_MS);
  assert.equal(isRefreshed, false);

  finish(makeRinks("B"));
  await nextTurn();
  assert.equal(isRefreshed, true);
  assert.deepEqual(store.getRinks(), makeRinks("B"));
  assert.equal(store.getStatus().ageMs, 0);
  assert.notEqual(store.getStatus().version, version);
});

test("the version only changes when the rinks do", async (t) => {
  const { store, wait } = setUp(t);
  await store.start();
  const { version } = store.getStatus();
  await wait(60);
  assert.equal(store.getStatus().version, version);
  assert.equal(store.getStatus().ageMs, 0);
});

test("keeps the old copy when a refresh fails, and waits longer and longer", async (t) => {
  const { store, city, wait } = setUp(t);
  await store.start();
  const statuses: object[] = [];
  store.subscribe(() => statuses.push(store.getStatus()));
  city.answer = new CityUnreachableError("Down");
  await wait(10);
  assert.equal(city.count, 2);
  assert.deepEqual(store.getRinks(), makeRinks("A"));
  const { version } = store.getStatus();
  assert.deepEqual(statuses, [{ version, ageMs: 10 * MINUTE_MS, isCityDown: true }]);

  let count = 2;
  for (const minutes of [1, 2, 4, 8, 16, 30, 30]) {
    await wait(minutes - 1);
    store.subscribe(() => undefined)(); // Visitors don't cause extra tries
    await store.start();
    await nextTurn();
    assert.equal(city.count, count, `Waits ${minutes} minutes`);
    await wait(1);
    count++;
    assert.equal(city.count, count);
  }

  city.answer = makeRinks("B");
  await wait(30);
  assert.deepEqual(store.getRinks(), makeRinks("B"));
  assert.equal(store.getStatus().isCityDown, false);
  await wait(9);
  assert.equal(city.count, count + 1, "Back to every 10 minutes");
  await wait(1);
  assert.equal(city.count, count + 2);
});

test("rinks can change between refreshes, which doesn't make them newer", async (t) => {
  const { store, wait } = setUp(t);
  store.update(() => makeRinks("Too early"));
  assert.equal(store.getRinks(), null);

  await store.start();
  const { version } = store.getStatus();
  let count = 0;
  store.subscribe(() => count++);
  await wait(5);
  store.update(({ en }) => ({ en, fr: makeRinks("B").fr }));
  assert.deepEqual(store.getRinks(), { en: makeRinks("A").en, fr: makeRinks("B").fr });
  assert.equal(count, 1);
  assert.notEqual(store.getStatus().version, version);
  assert.equal(store.getStatus().ageMs, 5 * MINUTE_MS);
});

test("only says that the city is down if that is the reason", async (t) => {
  const { store, city, wait } = setUp(t);
  city.answer = new Error("Can't read the page");
  await store.start();
  assert.deepEqual(store.getStatus(), { version: null, ageMs: null, isCityDown: false });
  city.answer = new CityUnreachableError("Down");
  await wait(1);
  assert.deepEqual(store.getStatus(), { version: null, ageMs: null, isCityDown: true });
});
