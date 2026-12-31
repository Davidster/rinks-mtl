/**
 * Which rinks to show and in what order, and the links that share that. None of this needs the page
 * or the map, so that tests can run it (see tests/unit).
 */

import Fuse from "fuse.js";
import { distanceKm } from "./mapGeometry.js";

// Client-side type definitions (can't import from server-side types)
export interface Rink {
  readonly type: string;
  readonly iceStatus: string;
  /** The city's words about the ice, like "Déblayée et resurfacée". Not known at first, or ever. */
  readonly iceCondition?: string;
  readonly lastUpdatedRaw: string;
  readonly lastUpdated: string | null; // ISO date string
  readonly isOpen: boolean;
  readonly name: string;
  /** The city's page about it */
  readonly hyperlink: string;
  /** How its address on our site ends, if that isn't like the hyperlink */
  readonly pageName?: string;
  readonly address: string;
  /** Where the rink is, which is not always who runs it */
  readonly city: string;
  /** Where we read about it, like "montreal" for the city's site. Several can be in the same city. */
  readonly source: string;
  readonly lat?: number;
  readonly lng?: number;
}

/** How many places near a park its details show */
export const NEARBY_PARK_COUNT = 5;

const HOUR_MS = 60 * 60 * 1000;

// The city's times are Montreal times, so "today" means today in Montreal
export const MONTREAL_TIME_ZONE = "America/Toronto";
// Swedish dates are like "2026-12-29" in every browser. Canadian ones aren't in some versions.
const montrealDay = new Intl.DateTimeFormat("sv-SE", { timeZone: MONTREAL_TIME_ZONE });

/** Gets the day that it is in Montreal at some moment, like "2026-12-29" */
export function getMontrealDay(date: Date): string {
  return montrealDay.format(date);
}

/** Gets the day that it was in Montreal some days ago, like "2026-12-29". 0 is today. */
export function getDayBefore(days: number): string {
  const date = new Date(getMontrealDay(new Date())); // In UTC, where every day has 24 hours
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

const montrealTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: MONTREAL_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * Checks whether only the day of an update is known. Some cities don't say the time, and those updates
 * count as from the start of the day, at midnight, so that they never look more recent than they are.
 */
export function hasNoTime(date: Date): boolean {
  return montrealTime.format(date) === "00:00";
}

/**
 * How many days back the filter's longer options go. They are whole days, since some cities only say the
 * day of an update. "4h" is the only one that needs the time. Today is one of the 7 days.
 */
const DAYS_BACK = { today: 0, yesterday: 1, "7d": 6 };

export type LastUpdatedFilter = "all" | "4h" | keyof typeof DAYS_BACK;

/** What the options are in links. "12h" and "24h" are from before 2026-12-29, when they were hours. */
const UPDATED_IN_LINKS: ReadonlyMap<string | null, LastUpdatedFilter> = new Map([
  ["4h", "4h"],
  ["today", "today"],
  ["yesterday", "yesterday"],
  ["7d", "7d"],
  ["12h", "today"],
  ["24h", "yesterday"],
]);

export interface FilterState {
  readonly showOpenOnly: boolean;
  readonly showMultipleRinks: boolean;
  readonly searchTerm: string;
  readonly lastUpdatedFilter: LastUpdatedFilter;
  /** Whether lastUpdatedFilter keeps the rinks whose city doesn't say when it updated them */
  readonly includeUndated: boolean;
}

export interface FilteredRink {
  readonly rink: Rink;
  readonly index: number;
  readonly searchScore: number;
}

/**
 * Gets the key identifying a rink's location, or null if the rink has no coordinates.
 */
export function getLocationKey(rink: Rink): string | null {
  if (rink.lat === undefined || rink.lng === undefined) {
    return null;
  }
  return `${rink.lat.toFixed(6)},${rink.lng.toFixed(6)}`;
}

/**
 * Gets the key of the park that a rink is at, for lists that also have rinks without coordinates.
 * Those are together if they have the same page on the city's site.
 */
export function getParkKey(rink: Rink): string {
  return getLocationKey(rink) ?? `${rink.hyperlink} ${rink.name}`;
}

/**
 * Groups rinks by location, without those that have no coordinates. Both the locations and the rinks
 * at each one stay in order.
 */
export function groupByLocation(rinks: readonly Rink[]): ReadonlyMap<string, readonly Rink[]> {
  return groupRinks(rinks, getLocationKey);
}

/**
 * Groups rinks by a key, without those whose key is null. Everything stays in order.
 */
export function groupRinks(
  rinks: readonly Rink[],
  getKey: (rink: Rink) => string | null
): ReadonlyMap<string, readonly Rink[]> {
  const groups = new Map<string, Rink[]>();
  for (const rink of rinks) {
    const key = getKey(rink);
    if (key === null) {
      continue;
    }
    const group = groups.get(key);
    if (group) {
      group.push(rink);
    } else {
      groups.set(key, [rink]);
    }
  }
  return groups;
}

/**
 * Removes the differences that shouldn't matter in a search: "Parc François-Perrault" becomes "parc
 * francois perrault". Every character stays in its place, so matches can be highlighted.
 */
export function simplifyForSearch(text: string): string {
  return text
    .normalize()
    .replace(/[^ -~]/g, (character) => character.normalize("NFD").charAt(0)) // Drops accents
    .replace(/’/g, "'") // Phones type curly apostrophes
    .replace(/[-–]/g, " ")
    .toLowerCase();
}

// Words that are typed with fewer letters than this have to be whole, except the last one. Otherwise,
// "d'h" would find every "des Hirondelles".
const MIN_PARTIAL_LENGTH = 3;

/**
 * Prepares to find a search in texts where its words can go on: "point cl" is in "pointe claire".
 * @param simplifiedTerm - From simplifyForSearch, like the texts
 * @returns Gets where each typed word starts and ends in a text, or nothing if they aren't all there,
 *   next to each other
 */
export function createWordFinder(
  simplifiedTerm: string
): (simplifiedText: string) => readonly { readonly start: number; readonly end: number }[] {
  const words = simplifiedTerm.split(/[^a-z0-9]+/).filter((word) => word !== "");
  // Every group is next to the previous one: what is before the first word, the word, what is before
  // the second one, and so on
  const groups = words.map((word, index) => {
    const previousWord = words[index - 1];
    const rest = previousWord && previousWord.length >= MIN_PARTIAL_LENGTH ? "[a-z0-9]*" : "";
    return `(${previousWord ? `${rest}[^a-z0-9]+` : "^|[^a-z0-9]"})(${word})`;
  });
  const pattern = new RegExp(groups.join(""));
  return (simplifiedText) => {
    const match = words.length > 0 ? pattern.exec(simplifiedText) : null;
    let end = match?.index ?? 0;
    return words.flatMap((word, index) => {
      if (!match) {
        return [];
      }
      const start = end + (match[index * 2 + 1] ?? "").length;
      end = start + word.length;
      return [{ start, end }];
    });
  };
}

/** What the search looks at */
const SEARCH_KEYS = ["name", "address", "type", "iceStatus", "city"] as const;

/** Rinks that are ready to be searched, from createSearchIndex */
export interface SearchIndex {
  /** With texts from simplifyForSearch */
  readonly rinks: readonly Rink[];
  /** Forgives a typo in longer searches */
  readonly fuse: Fuse<Rink>;
}

/**
 * Prepares rinks for searching with filterRinks.
 */
export function createSearchIndex(rinks: readonly Rink[]): SearchIndex {
  const searchableRinks = rinks.map((rink) => ({
    ...rink,
    name: simplifyForSearch(rink.name),
    address: simplifyForSearch(rink.address),
    city: simplifyForSearch(rink.city),
    type: simplifyForSearch(rink.type),
    iceStatus: simplifyForSearch(rink.iceStatus),
  }));
  const fuse = new Fuse(searchableRinks, {
    keys: [...SEARCH_KEYS],
    includeMatches: true, // To know which keys matched
    threshold: 0.1, // 0.0 = perfect match, 1.0 = match anything
    ignoreLocation: true, // Otherwise only words near the start of a text are found
    ignoreFieldNorm: true, // Shorter names aren't better matches, so open rinks come first
  });
  return { rinks: searchableRinks, fuse };
}

/**
 * Searches rinks. "Mont" finds Parc du Mont-Royal before the rest of Montreal, but once a city's whole
 * name is typed, all of its rinks match equally.
 * @returns How well each rink that was found matches, by its index: 0, or 1 if that is worse
 */
function searchRinks(
  { rinks, fuse }: SearchIndex,
  searchTerm: string
): ReadonlyMap<number, number> {
  const term = simplifyForSearch(searchTerm);
  const findWords = createWordFinder(term);
  const fuseKeys = new Map(
    fuse.search(term).map(({ refIndex, matches }) => [refIndex, matches?.map(({ key }) => key)])
  );
  return new Map(
    rinks.flatMap((rink, index) => {
      const keys = [
        ...(fuseKeys.get(index) ?? []),
        ...SEARCH_KEYS.filter((key) => findWords(rink[key]).length > 0),
      ];
      // A letter can be missing, like in "Point Claire"
      const isWholeCity = term.trim().length >= rink.city.length - 1;
      const isBest = isWholeCity || keys.some((key) => key !== "city");
      return keys.length > 0 ? [[index, isBest ? 0 : 1] as const] : [];
    })
  );
}

/**
 * Gets the rink whose name, address and page on the city's site stand for a whole park. At a few
 * parks, a refrigerated rink or a snow park has a page of its own, with a longer address.
 */
export function getMainRink(rinks: readonly Rink[]): Rink | undefined {
  return [...rinks].sort((a, b) => a.hyperlink.length - b.hyperlink.length)[0];
}

/**
 * Gets the rink whose name a park's card has: the main one, or if that doesn't match the filters or
 * the search, the first one that does. Null if none do.
 */
export function getShownRink(rinks: readonly Rink[], matches: ReadonlySet<Rink>): Rink | null {
  return getMainRink(rinks.filter((rink) => matches.has(rink))) ?? null;
}

/**
 * Checks if the filter can't tell how long ago a rink was updated, since the city doesn't say when. For "4h",
 * a day without a time isn't enough either, unless those hours were all after that day.
 */
function isUndated({ lastUpdated }: Rink, filter: LastUpdatedFilter): boolean {
  if (lastUpdated === null) {
    return true;
  }
  const date = new Date(lastUpdated);
  if (filter !== "4h" || Number.isNaN(date.getTime()) || !hasNoTime(date)) {
    return false;
  }
  return getMontrealDay(date) >= getMontrealDay(new Date(Date.now() - 4 * HOUR_MS));
}

/**
 * Checks if a rink was updated recently enough for the filter. Dates that can't be read only pass while the
 * filter is off.
 */
function isRecentEnough(lastUpdatedIso: string, filter: LastUpdatedFilter): boolean {
  if (filter === "all") {
    return true;
  }
  const date = new Date(lastUpdatedIso);
  if (Number.isNaN(date.getTime())) {
    return false;
  }
  return filter === "4h"
    ? Date.now() - date.getTime() <= 4 * HOUR_MS
    : getMontrealDay(date) >= getDayBefore(DAYS_BACK[filter]);
}

/**
 * Gets how far a rink is from a position in kilometers, or null if the rink has no coordinates.
 */
export function getRinkDistance(
  { lat, lng }: Rink,
  position: google.maps.LatLngLiteral
): number | null {
  return lat === undefined || lng === undefined ? null : distanceKm(position, { lat, lng });
}

/** Another place with rinks, and how far it is */
export interface NearbyPlace {
  /** All the rinks there, including those that don't match the filters */
  readonly rinks: readonly Rink[];
  /** From getShownRink. Null if no rink there matches the filters. */
  readonly shownRink: Rink | null;
  readonly distance: number; // In kilometers
}

/**
 * Gets the places that are the closest to another one and have rinks that match the filters.
 * @param filteredRinks - The rinks that match the filters
 * @param locationKey - The other place's key, from getLocationKey
 * @returns Also how many rinks the filters hide at the places that would otherwise be the closest
 */
export function getNearbyPlaces(
  allRinks: readonly Rink[],
  filteredRinks: readonly Rink[],
  locationKey: string,
  count: number
): { readonly places: readonly NearbyPlace[]; readonly hiddenRinkCount: number } {
  const groups = groupByLocation(allRinks);
  const place = groups.get(locationKey)?.[0];
  if (place?.lat === undefined || place.lng === undefined) {
    return { places: [], hiddenRinkCount: 0 };
  }
  const position = { lat: place.lat, lng: place.lng };
  const matches = new Set(filteredRinks);
  const closest = Array.from(groups)
    .flatMap(([key, rinks]) => {
      const distance = rinks[0] ? getRinkDistance(rinks[0], position) : null;
      const shownRink = getShownRink(rinks, matches);
      return key === locationKey || distance === null ? [] : [{ key, rinks, shownRink, distance }];
    })
    .sort((a, b) => a.distance - b.distance);
  return {
    places: closest.filter(({ shownRink }) => shownRink !== null).slice(0, count),
    hiddenRinkCount: closest
      .slice(0, count)
      .filter(({ shownRink }) => shownRink === null)
      .flatMap(({ rinks }) => rinks).length,
  };
}

/**
 * Filters rinks based on filter state, and sorts them: the best search matches first, then open
 * rinks, then the most recently updated.
 * @param searchIndex - From createSearchIndex, for the same rinks
 * @param nearTo - Sorts the rinks closest to here first, before all of the above
 */
export function filterRinks(
  allRinks: readonly Rink[],
  filterState: FilterState,
  searchIndex: SearchIndex | null,
  nearTo: google.maps.LatLngLiteral | null = null
): readonly FilteredRink[] {
  const { showOpenOnly, showMultipleRinks, searchTerm } = filterState;
  const { lastUpdatedFilter, includeUndated } = filterState;
  const isRecent = (rink: Rink): boolean =>
    lastUpdatedFilter === "all" ||
    (rink.lastUpdated === null || isUndated(rink, lastUpdatedFilter)
      ? includeUndated
      : isRecentEnough(rink.lastUpdated, lastUpdatedFilter));

  // Lower scores are better matches. Without a search, all rinks match equally.
  const searchScores = searchTerm && searchIndex ? searchRinks(searchIndex, searchTerm) : null;

  let filtered: readonly FilteredRink[] = allRinks.flatMap((rink, index) => {
    const searchScore = searchScores ? searchScores.get(index) : 0;
    const isShown = searchScore !== undefined && (!showOpenOnly || rink.isOpen) && isRecent(rink);
    return isShown ? [{ rink, index, searchScore }] : [];
  });

  if (showMultipleRinks) {
    // Only counts the rinks that match the other filters
    const groups = groupByLocation(filtered.map(({ rink }) => rink));
    filtered = filtered.filter(
      ({ rink }) => (groups.get(getLocationKey(rink) ?? "")?.length ?? 0) > 1
    );
  }

  const distances = new Map(
    nearTo ? filtered.map(({ rink }) => [rink, getRinkDistance(rink, nearTo) ?? Infinity]) : []
  );

  return [...filtered].sort((a, b) => {
    const aDistance = distances.get(a.rink) ?? 0;
    const bDistance = distances.get(b.rink) ?? 0;
    if (aDistance !== bDistance) {
      return aDistance < bDistance ? -1 : 1;
    }
    if (a.searchScore !== b.searchScore) {
      return a.searchScore - b.searchScore;
    }
    if (a.rink.isOpen !== b.rink.isOpen) {
      return a.rink.isOpen ? -1 : 1;
    }
    const aUpdated = a.rink.lastUpdated ?? "";
    const bUpdated = b.rink.lastUpdated ?? "";
    if (aUpdated !== bUpdated) {
      return aUpdated > bUpdated ? -1 : 1;
    }
    return a.index - b.index;
  });
}

/**
 * Counts the rinks that match the other filters, but that lastUpdatedFilter only keeps with includeUndated.
 * This is the same whether that is on or not. 0 without lastUpdatedFilter, which then keeps them all.
 */
export function countUndatedRinks(
  allRinks: readonly Rink[],
  filterState: FilterState,
  searchIndex: SearchIndex | null
): number {
  if (filterState.lastUpdatedFilter === "all") {
    return 0;
  }
  const count = (includeUndated: boolean): number =>
    filterRinks(allRinks, { ...filterState, includeUndated }, searchIndex).length;
  return count(true) - count(false);
}

/**
 * Writes filters as a link's query, like "?open=true", or "" if they are all off.
 */
export function filtersToQuery(filterState: FilterState): string {
  const { showOpenOnly, showMultipleRinks, searchTerm } = filterState;
  const { lastUpdatedFilter, includeUndated } = filterState;
  const params = new URLSearchParams();

  if (showOpenOnly) {
    params.set("open", "true");
  }
  if (showMultipleRinks) {
    params.set("multiple", "true");
  }
  if (searchTerm) {
    params.set("search", searchTerm);
  }
  if (lastUpdatedFilter !== "all") {
    params.set("updated", lastUpdatedFilter);
    if (includeUndated) {
      params.set("undated", "true");
    }
  }

  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Reads filters from a link's query. Whatever it doesn't have, or that makes no sense, is off.
 */
export function filtersFromQuery(query: string): FilterState {
  const params = new URLSearchParams(query);
  const lastUpdatedFilter = UPDATED_IN_LINKS.get(params.get("updated")) ?? "all";
  return {
    showOpenOnly: params.get("open") === "true",
    showMultipleRinks: params.get("multiple") === "true",
    searchTerm: params.get("search") ?? "",
    lastUpdatedFilter,
    includeUndated: lastUpdatedFilter !== "all" && params.get("undated") === "true",
  };
}
