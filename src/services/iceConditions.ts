/**
 * Adds the condition of the ice to the rinks, like "Déblayée et resurfacée". The city's listing only
 * says open or closed: the condition is on the page about each park. A page is read again right away
 * when the listing has a new date or status for one of its rinks. The city may also change a condition
 * without a new date, so pages are read again after a while anyway.
 */

import { existsSync, readFileSync, writeFileSync } from "fs";
import { fetchCityPage } from "../parsers/cityPage.js";
import { parseIceConditions, type IceCondition } from "../parsers/montrealRinks.js";
import type { Rink } from "../types/rink.js";
import type { RinksByLanguage } from "./rinkStore.js";

/**
 * What was read so far, by the address of the city's page. Not in the repo: it is only there so that
 * the dev server doesn't read every page again each time it restarts.
 */
const CONDITIONS_FILE = "ice_conditions.json";

// New rinks aren't shown until this is over. It is enough for the few parks that change at once.
const TIME_LIMIT_MS = 3000;
const PAGE_TIME_LIMIT_MS = 10 * 1000;
// More than 15 aren't faster, and slow the city's site down (measured on 2026-12-28)
const PAGES_AT_ONCE = 10;

// How long a new version of the site waits for the conditions before it goes live. Railway gives up on
// it after 5 minutes.
const MAX_READY_WAIT_MS = 2 * 60 * 1000;

// The wait before reading a page again if it didn't have what the listing says, which doubles every
// time. Otherwise, every page would be read every 10 minutes if the city changed how they look.
const MIN_RETRY_MS = 5 * 60 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;

// How old the conditions of a park get, if it has an open rink or not
const MAX_OPEN_AGE_MS = 60 * 60 * 1000;
const MAX_CLOSED_AGE_MS = 24 * 60 * 60 * 1000;

/** What a page about a park said */
interface ParkConditions {
  readonly readAt: number;
  readonly rinks: readonly IceCondition[];
}

type Conditions = Readonly<Record<string, ParkConditions>>;

export interface IceConditions {
  /** Adds the conditions that were already read */
  addKnown(rinks: RinksByLanguage): RinksByLanguage;
  /** Reads the new conditions and adds them, or only those that it could read in 3 seconds */
  addAll(rinks: RinksByLanguage): Promise<RinksByLanguage>;
  /** Whether every page was tried once since the server started, or that is taking too long */
  isReady(): boolean;
}

function loadConditions(): Conditions {
  if (!existsSync(CONDITIONS_FILE)) {
    return {};
  }
  try {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    return JSON.parse(readFileSync(CONDITIONS_FILE, "utf8")) as Conditions;
  } catch (error) {
    console.error("Error loading the ice conditions:", error);
    return {};
  }
}

function saveConditions(conditions: Conditions): void {
  try {
    writeFileSync(CONDITIONS_FILE, JSON.stringify(conditions));
  } catch (error) {
    console.error("Error saving the ice conditions:", error);
  }
}

/**
 * Finds the condition of each rink, or undefined for those whose page wasn't read since they last
 * changed. If a park has two rinks that look the same, each one gets its own condition.
 */
function findConditions(
  rinks: readonly Rink[],
  conditions: Conditions
): readonly (IceCondition | undefined)[] {
  const used = new Set<IceCondition>();
  return rinks.map((rink) => {
    const found = conditions[rink.hyperlink]?.rinks.find(
      (condition) =>
        !used.has(condition) &&
        condition.type === rink.type &&
        condition.lastUpdatedRaw === rink.lastUpdatedRaw &&
        condition.isOpen === rink.isOpen
    );
    if (found) {
      used.add(found);
    }
    return found;
  });
}

function addConditions(rinks: readonly Rink[], conditions: Conditions): readonly Rink[] {
  const found = findConditions(rinks, conditions);
  return rinks.map((rink, index) => {
    const iceCondition = found[index]?.condition;
    return iceCondition ? { ...rink, iceCondition } : rink;
  });
}

/**
 * Gets the pages to read: first those of rinks whose condition isn't known, then those that were read
 * too long ago. In both cases, parks with an open rink are first.
 */
function getPagesToRead(rinks: readonly Rink[], conditions: Conditions): readonly string[] {
  const found = findConditions(rinks, conditions);
  const isOld = ({ hyperlink, isOpen }: Rink): boolean =>
    Date.now() - (conditions[hyperlink]?.readAt ?? 0) >=
    (isOpen ? MAX_OPEN_AGE_MS : MAX_CLOSED_AGE_MS);
  const openFirst = (someRinks: readonly Rink[]): readonly Rink[] =>
    [...someRinks].sort((a, b) => Number(b.isOpen) - Number(a.isOpen));
  const toRead = [
    ...openFirst(rinks.filter((_, index) => !found[index])),
    ...openFirst(rinks.filter(isOld)),
  ];
  return [...new Set(toRead.map((rink) => rink.hyperlink))];
}

/**
 * Logs the conditions that changed although the rink's date and status didn't, to know if the city
 * does that.
 */
function logSilentChanges(rinks: readonly Rink[], before: Conditions, after: Conditions): void {
  const newConditions = findConditions(rinks, after);
  findConditions(rinks, before).forEach((old, index) => {
    const changed = newConditions[index];
    if (old && changed && old.condition !== changed.condition) {
      console.warn(
        `[ICE] ${rinks[index]?.hyperlink} changed without a new date: "${old.condition}" is now "${changed.condition}"`
      );
    }
  });
}

/** Reads a page about a park. Null if that fails. */
async function fetchConditions(
  url: string,
  isFrench: boolean
): Promise<readonly IceCondition[] | null> {
  try {
    const html = await fetchCityPage(url, AbortSignal.timeout(PAGE_TIME_LIMIT_MS));
    return parseIceConditions(html, isFrench);
  } catch (error) {
    console.error(`[ICE] Failed to fetch ${url}:`, error);
    return null;
  }
}

/**
 * Creates the conditions, which aren't read until there are rinks to add them to.
 * @param onMore - Called when the conditions that addAll had no time for were read
 */
export function createIceConditions(onMore: () => void): IceConditions {
  let known: Conditions | null = null; // Null until the file is loaded
  let reading: Promise<void> | null = null;
  let startedAt: number | null = null; // When there were rinks for the first time
  let isFirstRoundDone = false;
  const retries = new Map<string, { readonly wait: number; readonly at: number }>();

  const readPage = async (url: string, { fr, en }: RinksByLanguage): Promise<void> => {
    const rinksThere = [...fr, ...en].filter((rink) => rink.hyperlink === url);
    const isFrench = fr.some((rink) => rink.hyperlink === url);
    const conditions = await fetchConditions(url, isFrench);
    if (conditions) {
      const before = known ?? {};
      known = { ...before, [url]: { readAt: Date.now(), rinks: conditions } };
      saveConditions(known);
      logSilentChanges(rinksThere, before, known);
      if (findConditions(rinksThere, known).every((condition) => condition)) {
        retries.delete(url);
        return;
      }
    }
    // The page can also be a bit behind the listing, or the other way around
    const lastWait = retries.get(url)?.wait;
    const wait = lastWait ? Math.min(lastWait * 2, MAX_RETRY_MS) : MIN_RETRY_MS;
    retries.set(url, { wait, at: Date.now() + wait });
    console.warn(`[ICE] ${url} didn't have what the listing says`);
  };

  const readAll = async (rinks: RinksByLanguage): Promise<void> => {
    const urls = getPagesToRead([...rinks.fr, ...rinks.en], (known ??= loadConditions())).filter(
      (url) => Date.now() >= (retries.get(url)?.at ?? 0)
    );
    if (urls.length === 0) {
      return;
    }
    console.info(`[ICE] Reading ${urls.length} pages about parks`);
    const left = [...urls];
    const readNext = async (): Promise<void> => {
      for (let url = left.shift(); url !== undefined; url = left.shift()) {
        await readPage(url, rinks);
      }
    };
    await Promise.all(Array.from({ length: PAGES_AT_ONCE }, readNext));
    console.info(`[ICE] Read ${urls.length} pages about parks`);
  };

  const addKnown = ({ en, fr }: RinksByLanguage): RinksByLanguage => {
    const conditions = (known ??= loadConditions());
    return { en: addConditions(en, conditions), fr: addConditions(fr, conditions) };
  };

  return {
    addKnown,
    addAll: async (rinks) => {
      startedAt ??= Date.now();
      reading ??= readAll(rinks).finally(() => {
        reading = null;
        isFirstRoundDone = true;
      });
      const isDone = await Promise.race([
        reading.then(() => true),
        new Promise<false>((resolve) => {
          setTimeout(() => resolve(false), TIME_LIMIT_MS).unref();
        }),
      ]);
      if (!isDone) {
        void reading.then(onMore);
      }
      return addKnown(rinks);
    },
    isReady: () =>
      isFirstRoundDone || (startedAt !== null && Date.now() - startedAt >= MAX_READY_WAIT_MS),
  };
}
