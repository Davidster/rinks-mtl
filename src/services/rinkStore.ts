/**
 * Keeps a copy of the city's rinks, so that visitors never wait for the city's site. The copy is
 * refreshed in the background, and only replaced once everything worked.
 */

import { createHash } from "crypto";
import { CityUnreachableError } from "../parsers/montrealRinks.js";
import type { Rink } from "../types/rink.js";

const MINUTE_MS = 60 * 1000;

// How old the copy gets while someone has the site open, and while nobody does
const REFRESH_MS = 10 * MINUTE_MS;
const IDLE_REFRESH_MS = 60 * MINUTE_MS;

// The wait after a failed refresh doubles every time, from 1 minute up to this
const MAX_RETRY_MS = 30 * MINUTE_MS;

export interface RinksByLanguage {
  readonly en: readonly Rink[];
  readonly fr: readonly Rink[];
}

/** What pages need to know to stay up to date. The type is also in public/liveRinks.ts. */
export interface RinksStatus {
  /** Changes when the rinks do. Null if there are none yet. */
  readonly version: string | null;
  /** How long ago the city's site was last read. Not a date, since visitors' clocks can be wrong. */
  readonly ageMs: number | null;
  /** Whether the last refresh failed because the city's site couldn't be reached */
  readonly isCityDown: boolean;
}

export interface RinkStore {
  /** Gets the rinks right away, or null if they never loaded */
  getRinks(): RinksByLanguage | null;
  getStatus(): RinksStatus;
  /** Loads the rinks if that was never tried, and waits for it. Later tries are on a schedule. */
  start(): Promise<void>;
  /** Changes the rinks between refreshes, which subscribers are told about. Does nothing without rinks. */
  update(change: (rinks: RinksByLanguage) => RinksByLanguage): void;
  /**
   * Refreshes more often while someone is subscribed, and right away if the copy is too old for that.
   * @param onRefreshed - Called after every refresh, whether it worked or not, and after updates
   * @returns Unsubscribes
   */
  subscribe(onRefreshed: () => void): () => void;
}

/**
 * Creates an empty store, which doesn't load anything until it is started or subscribed to.
 */
export function createRinkStore(loadRinks: () => Promise<RinksByLanguage>): RinkStore {
  let copy: {
    readonly rinks: RinksByLanguage;
    readonly version: string;
    readonly loadedAt: number;
  } | null = null;
  let lastTryAt: number | null = null;
  let failureCount = 0; // Since the last refresh that worked
  let isCityDown = false;
  let refreshing: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const subscribers = new Set<() => void>();

  const setCopy = (rinks: RinksByLanguage, loadedAt: number): void => {
    const version = createHash("sha1").update(JSON.stringify(rinks)).digest("hex");
    copy = { rinks, version, loadedAt };
  };

  const load = async (): Promise<void> => {
    try {
      setCopy(await loadRinks(), Date.now());
      failureCount = 0;
      isCityDown = false;
    } catch (error) {
      failureCount++;
      isCityDown = error instanceof CityUnreachableError;
      console.error(`[REFRESH] Failed ${failureCount} times in a row:`, error);
    }
    lastTryAt = Date.now();
  };

  const refresh = (): Promise<void> => {
    refreshing ??= load().then(() => {
      refreshing = null;
      schedule();
      subscribers.forEach((onRefreshed) => onRefreshed());
    });
    return refreshing;
  };

  /** Plans the next refresh, instead of the one that was planned */
  const schedule = (): void => {
    if (refreshing) {
      return; // Calls this once it is done
    }
    if (timer) {
      clearTimeout(timer);
    }
    const usualWait = subscribers.size > 0 ? REFRESH_MS : IDLE_REFRESH_MS;
    const wait =
      failureCount > 0 ? Math.min(MINUTE_MS * 2 ** (failureCount - 1), MAX_RETRY_MS) : usualWait;
    const elapsed = lastTryAt === null ? Infinity : Date.now() - lastTryAt;
    timer = setTimeout(() => void refresh(), Math.max(0, wait - elapsed));
    timer.unref(); // Doesn't keep the process running by itself
  };

  return {
    getRinks: () => copy?.rinks ?? null,
    getStatus: () => ({
      version: copy?.version ?? null,
      ageMs: copy ? Date.now() - copy.loadedAt : null,
      isCityDown,
    }),
    start: async () => {
      if (lastTryAt === null) {
        await refresh();
      }
    },
    update: (change) => {
      if (copy) {
        setCopy(change(copy.rinks), copy.loadedAt);
        subscribers.forEach((onRefreshed) => onRefreshed());
      }
    },
    subscribe: (onRefreshed) => {
      subscribers.add(onRefreshed);
      schedule();
      return () => {
        subscribers.delete(onRefreshed);
        schedule();
      };
    },
  };
}
