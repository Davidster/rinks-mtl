/**
 * The addresses of the parks' pages, like /fr/patinoires/parc-jarry. They end like the city's page
 * about the park. The server uses this too, so it can't need the page.
 */

import { getMainRink, groupByLocation, type Rink } from "./rinkFilters.js";
import type { ClientTranslations } from "./translations.js";

const NAME_BLANK = "{park}";

export interface Park {
  readonly key: string; // From getLocationKey
  readonly rinks: readonly Rink[];
}

function getName({ hyperlink }: Rink): string {
  return hyperlink.split("/").at(-1) ?? "";
}

/**
 * Gets the address of a park's page.
 * @param rinks - The rinks there. At a few parks, some have their own page on the city's site.
 */
export function getParkPath(rinks: readonly Rink[], { parkPath }: ClientTranslations): string {
  const mainRink = getMainRink(rinks);
  return parkPath.replace(NAME_BLANK, encodeURIComponent(mainRink ? getName(mainRink) : ""));
}

/**
 * Gets the park's name from the address of its page, or null if it isn't one in this language.
 */
export function getNameInPath(path: string, { parkPath }: ClientTranslations): string | null {
  const start = parkPath.replace(NAME_BLANK, "");
  const name = path.startsWith(start) ? path.slice(start.length).replace(/\/$/, "") : "";
  return name === "" || name.includes("/") ? null : name;
}

/**
 * Finds the park that has a name in its address, or null if there is none. That includes the other
 * names of parks with several pages on the city's site.
 */
export function findPark(allRinks: readonly Rink[], name: string): Park | null {
  for (const [key, rinks] of groupByLocation(allRinks)) {
    if (rinks.some((rink) => getName(rink) === name)) {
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
