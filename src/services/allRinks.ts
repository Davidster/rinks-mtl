/**
 * Puts the rinks of every source together. Each source has its own store, which refreshes and fails by
 * itself, so one that is slow or down doesn't change anything for the others.
 */

import type { RinksByLanguage, RinkStore } from "./rinkStore.js";

// How long a new version of the site waits for the other sources before it goes live. Railway gives up
// on it after 5 minutes.
const MAX_READY_WAIT_MS = 2 * 60 * 1000;

export interface AllRinks extends Omit<RinkStore, "update"> {
  /** Whether every source has rinks. If not, a park that can't be found may still exist. */
  hasAll(): boolean;
  /** Whether a new version of the site has enough rinks to go live */
  isReady(): boolean;
}

/**
 * Combines the stores. What it says about all of them together:
 * - The version changes when the rinks of any source do.
 * - The age is the most recent one, and the city is only down if they all are.
 * @param main - The source that the site can't go live without
 */
export function combineRinkStores(main: RinkStore, others: readonly RinkStore[]): AllRinks {
  const stores = [main, ...others];
  let startedAt: number | null = null;

  const hasAll = (): boolean => stores.every((store) => store.getRinks() !== null);

  return {
    getRinks: () => {
      const loaded = stores.flatMap((store): RinksByLanguage | [] => store.getRinks() ?? []);
      return loaded.length === 0
        ? null
        : { en: loaded.flatMap(({ en }) => en), fr: loaded.flatMap(({ fr }) => fr) };
    },
    getStatus: () => {
      const statuses = stores.map((store) => store.getStatus());
      const ages = statuses.flatMap(({ ageMs }) => ageMs ?? []);
      return {
        version:
          ages.length === 0 ? null : statuses.map(({ version }) => version ?? "none").join("-"),
        ageMs: ages.length === 0 ? null : Math.min(...ages),
        isCityDown: statuses.every(({ isCityDown }) => isCityDown),
      };
    },
    start: async () => {
      startedAt ??= Date.now();
      await Promise.all(stores.map((store) => store.start()));
    },
    subscribe: (onRefreshed) => {
      const unsubscribes = stores.map((store) => store.subscribe(onRefreshed));
      return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    },
    hasAll,
    isReady: () =>
      hasAll() ||
      (main.getRinks() !== null &&
        startedAt !== null &&
        Date.now() - startedAt >= MAX_READY_WAIT_MS),
  };
}
