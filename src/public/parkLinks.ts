/**
 * The addresses of the parks' pages, like /fr/patinoires/montreal/parc-jarry. They have the park's city,
 * and end like the city's page about the park, if it has one. The server uses this too, so it can't need
 * the page.
 */

import { getMainRink, groupByLocation, simplifyForSearch, type Rink } from "./rinkFilters.js";
import type { ClientTranslations } from "./translations.js";

const CITY_BLANK = "{city}";
const NAME_BLANK = "{park}";

/**
 * Whose park it is when an address has no city. Montreal was the only one until the addresses got one,
 * in the winter of 2026-2027. Old links and Google still use those, so keep this for good.
 */
const CITY_OF_OLD_ADDRESSES = "montreal";

export interface Park {
  readonly key: string; // From getLocationKey
  readonly rinks: readonly Rink[];
}

/** What the address of a park's page says, as it is written there */
export interface ParkAddress {
  readonly city: string;
  readonly name: string;
}

function getName({ hyperlink, pageName }: Rink): string {
  return pageName ?? hyperlink.split("/").at(-1) ?? "";
}

/**
 * Gets a rink's city like addresses have it: "Côte-Saint-Luc" becomes "cote-saint-luc".
 */
function getCity({ city }: Rink): string {
  return simplifyForSearch(city).replace(/[^a-z0-9]+/g, "-");
}

/**
 * Gets the address of a park's page.
 * @param rinks - The rinks there. At a few parks, some have their own page on the city's site.
 */
export function getParkPath(rinks: readonly Rink[], { parkPath }: ClientTranslations): string {
  const mainRink = getMainRink(rinks);
  return parkPath
    .replace(CITY_BLANK, mainRink ? getCity(mainRink) : "")
    .replace(NAME_BLANK, encodeURIComponent(mainRink ? getName(mainRink) : ""));
}

/**
 * Reads the address of a park's page. Null if it isn't one in this language. The park may not exist.
 */
export function getParkInPath(path: string, { parkPath }: ClientTranslations): ParkAddress | null {
  const [start = ""] = parkPath.split(CITY_BLANK, 1);
  if (!path.startsWith(start)) {
    return null;
  }
  const parts = path.slice(start.length).replace(/\/$/, "").split("/");
  const [city, name] = parts.length === 1 ? [CITY_OF_OLD_ADDRESSES, parts[0]] : parts;
  return city && name && parts.length <= 2 ? { city, name } : null;
}

/**
 * Finds the park that has an address, or null if there is none. That includes the other names of parks
 * with several pages on the city's site.
 */
export function findPark(allRinks: readonly Rink[], { city, name }: ParkAddress): Park | null {
  for (const [key, rinks] of groupByLocation(allRinks)) {
    if (rinks.some((rink) => getName(rink) === name && getCity(rink) === city)) {
      return { key, rinks };
    }
  }
  return null;
}

/**
 * Checks whether a click on a link should open it here, rather than in a new tab or window.
 */
export function isPlainClick({ ctrlKey, metaKey, shiftKey, altKey }: MouseEvent): boolean {
  return !ctrlKey && !metaKey && !shiftKey && !altKey;
}
