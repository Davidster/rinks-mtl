/**
 * What the server puts in the page of a park. It is the normal page, with the park's details open.
 */

import { findPark, getParkPath, type ParkAddress } from "../public/parkLinks.js";
import {
  filterRinks,
  filtersFromQuery,
  getNearbyPlaces,
  groupByLocation,
  NEARBY_PARK_COUNT,
  type Rink,
} from "../public/rinkFilters.js";
import { getClientTranslations } from "../public/translations.js";
import type { Language } from "./translations.js";

export type PageRinks = Readonly<Record<Language, readonly Rink[]>>;

export interface ParkPage {
  readonly rinks: readonly Rink[];
  /** The page's address in each language. Null if the city only has the park in the other one. */
  readonly paths: Readonly<Record<Language, string | null>>;
  readonly nearby: ReturnType<typeof getNearbyPlaces>;
}

/**
 * Gets the addresses of a place's page, by the key of its location, which both languages share.
 */
function getPaths(rinks: PageRinks, key: string): ParkPage["paths"] {
  const getPath = (lang: Language): string | null => {
    const rinksThere = groupByLocation(rinks[lang]).get(key);
    return rinksThere ? getParkPath(rinksThere, getClientTranslations(lang)) : null;
  };
  return { fr: getPath("fr"), en: getPath("en") };
}

/**
 * Gets the page of a park, or null if there is no such park.
 * @param address - From getParkInPath. The park's name in the other language also works.
 * @param query - The link's filters, which apply to the parks nearby
 */
export function getParkPage(
  rinks: PageRinks,
  lang: Language,
  address: ParkAddress,
  query: string
): ParkPage | null {
  const park =
    findPark(rinks[lang], address) ?? findPark(rinks[lang === "fr" ? "en" : "fr"], address);
  const rinksThere = park && groupByLocation(rinks[lang]).get(park.key);
  if (!rinksThere) {
    return null;
  }
  const filters = { ...filtersFromQuery(query), searchTerm: "" };
  const filteredRinks = filterRinks(rinks[lang], filters, null).map(({ rink }) => rink);
  return {
    rinks: rinksThere,
    paths: getPaths(rinks, park.key),
    nearby: getNearbyPlaces(rinks[lang], filteredRinks, park.key, NEARBY_PARK_COUNT),
  };
}

/**
 * Generates the list of the site's pages for search engines.
 * @param rinks - Null if there are none yet
 */
export function sitemapXml(siteUrl: string, rinks: PageRinks | null): string {
  const today = new Date().toISOString().slice(0, 10);
  const parks = Array.from(groupByLocation(rinks?.fr ?? [])).flatMap(([key, rinksThere]) => {
    const dates = rinksThere.flatMap(({ lastUpdated }) => lastUpdated?.slice(0, 10) ?? []);
    return rinks ? [{ paths: getPaths(rinks, key), updatedOn: dates.sort().at(-1) }] : [];
  });
  const urls = [{ paths: { fr: "/fr", en: "/en" }, updatedOn: today }, ...parks].flatMap(
    ({ paths, updatedOn }) => {
      const links = Object.entries(paths).flatMap(([lang, path]) =>
        path === null
          ? []
          : [
              {
                path,
                html: `<xhtml:link rel="alternate" hreflang="${lang}" href="${siteUrl}${path}"/>`,
              },
            ]
      );
      return links.map(
        ({ path }) => `  <url>
    <loc>${siteUrl}${path}</loc>${updatedOn ? `\n    <lastmod>${updatedOn}</lastmod>` : ""}
    ${links.map(({ html }) => html).join("\n    ")}
  </url>`
      );
    }
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join("\n")}
</urlset>
`;
}
