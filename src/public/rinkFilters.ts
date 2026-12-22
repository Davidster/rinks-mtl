/**
 * Which rinks to show and in what order, and the links that share that. None of this needs the page
 * or the map, so that tests can run it (see tests/unit).
 */

import Fuse from "fuse.js";

// Client-side type definitions (can't import from server-side types)
export interface Rink {
  readonly type: string;
  readonly iceStatus: string;
  readonly lastUpdatedRaw: string;
  readonly lastUpdated: string | null; // ISO date string
  readonly isOpen: boolean;
  readonly name: string;
  readonly hyperlink: string;
  readonly address: string;
  readonly lat?: number;
  readonly lng?: number;
}

const HOUR_MS = 60 * 60 * 1000;

/** The longest time since the last update that each option allows */
const UPDATE_WINDOWS_MS = {
  all: Infinity,
  "4h": 4 * HOUR_MS,
  "12h": 12 * HOUR_MS,
  "24h": 24 * HOUR_MS,
  "7d": 7 * 24 * HOUR_MS,
};

export type LastUpdatedFilter = keyof typeof UPDATE_WINDOWS_MS;

export interface FilterState {
  readonly showOpenOnly: boolean;
  readonly showMultipleRinks: boolean;
  /** The city's exact labels. None means all types. */
  readonly selectedTypes: readonly string[];
  readonly searchTerm: string;
  readonly lastUpdatedFilter: LastUpdatedFilter;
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
 * Groups rinks by location, without those that have no coordinates. Both the locations and the rinks
 * at each one stay in order.
 */
export function groupByLocation(rinks: readonly Rink[]): ReadonlyMap<string, readonly Rink[]> {
  const groups = new Map<string, Rink[]>();
  for (const rink of rinks) {
    const key = getLocationKey(rink);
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

/**
 * Prepares rinks for searching with filterRinks.
 */
export function createSearchIndex(rinks: readonly Rink[]): Fuse<Rink> {
  const searchableRinks = rinks.map((rink) => ({
    ...rink,
    name: simplifyForSearch(rink.name),
    address: simplifyForSearch(rink.address),
    type: simplifyForSearch(rink.type),
    iceStatus: simplifyForSearch(rink.iceStatus),
  }));
  return new Fuse(searchableRinks, {
    keys: ["name", "address", "type", "iceStatus"],
    threshold: 0.1, // 0.0 = perfect match, 1.0 = match anything
    ignoreLocation: true, // Otherwise only words near the start of a text are found
    ignoreFieldNorm: true, // Shorter names aren't better matches, so open rinks come first
  });
}

/**
 * Checks if a rink's lastUpdated date is within the specified time window.
 */
function isWithinTimeWindow(lastUpdatedIso: string, filter: LastUpdatedFilter): boolean {
  // Written so that dates that can't be read pass when the filter is off, and only then
  return (
    filter === "all" || Date.now() - new Date(lastUpdatedIso).getTime() <= UPDATE_WINDOWS_MS[filter]
  );
}

/**
 * Filters rinks based on filter state, and sorts them: the best search matches first, then open
 * rinks, then the most recently updated.
 * @param searchIndex - From createSearchIndex, for the same rinks
 */
export function filterRinks(
  allRinks: readonly Rink[],
  filterState: FilterState,
  searchIndex: Fuse<Rink> | null
): readonly FilteredRink[] {
  const { showOpenOnly, showMultipleRinks, selectedTypes, searchTerm, lastUpdatedFilter } =
    filterState;

  // Lower scores are better matches. Without a search, all rinks match equally.
  const searchScores =
    searchTerm && searchIndex
      ? new Map(
          searchIndex
            .search(simplifyForSearch(searchTerm))
            .map(({ refIndex, score }) => [refIndex, score ?? 1])
        )
      : null;

  let filtered: readonly FilteredRink[] = allRinks.flatMap((rink, index) => {
    const searchScore = searchScores ? searchScores.get(index) : 0;
    const isShown =
      searchScore !== undefined &&
      (selectedTypes.length === 0 || selectedTypes.includes(rink.type)) &&
      (!showOpenOnly || rink.isOpen) &&
      (!rink.lastUpdated || isWithinTimeWindow(rink.lastUpdated, lastUpdatedFilter));
    return isShown ? [{ rink, index, searchScore }] : [];
  });

  if (showMultipleRinks) {
    // Only counts the rinks that match the other filters
    const groups = groupByLocation(filtered.map(({ rink }) => rink));
    filtered = filtered.filter(
      ({ rink }) => (groups.get(getLocationKey(rink) ?? "")?.length ?? 0) > 1
    );
  }

  return [...filtered].sort((a, b) => {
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
 * Writes filters as a link's query, like "?open=true", or "" if they are all off.
 * @param typeCount - How many rink types there are, since selecting them all is the same as none
 */
export function filtersToQuery(filterState: FilterState, typeCount: number): string {
  const { showOpenOnly, showMultipleRinks, selectedTypes, searchTerm, lastUpdatedFilter } =
    filterState;
  const params = new URLSearchParams();

  if (showOpenOnly) {
    params.set("open", "true");
  }
  if (showMultipleRinks) {
    params.set("multiple", "true");
  }
  if (selectedTypes.length > 0 && selectedTypes.length < typeCount) {
    params.set("types", selectedTypes.join(","));
  }
  if (searchTerm) {
    params.set("search", searchTerm);
  }
  if (lastUpdatedFilter !== "all") {
    params.set("updated", lastUpdatedFilter);
  }

  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Reads filters from a link's query. Whatever it doesn't have, or that makes no sense, is off.
 */
export function filtersFromQuery(query: string): FilterState {
  const params = new URLSearchParams(query);
  const updated = params.get("updated");
  return {
    showOpenOnly: params.get("open") === "true",
    showMultipleRinks: params.get("multiple") === "true",
    selectedTypes: (params.get("types") ?? "").split(",").filter((type) => type.trim().length > 0),
    searchTerm: params.get("search") ?? "",
    lastUpdatedFilter:
      updated === "4h" || updated === "12h" || updated === "24h" || updated === "7d"
        ? updated
        : "all",
  };
}
