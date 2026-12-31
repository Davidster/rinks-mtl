/**
 * Reads the rinks of Côte-Saint-Luc. Its page about them has one small table, with both languages in every
 * cell, like "Bon / Good".
 */

import { parse } from "node-html-parser";
import { getPositions } from "../services/parkPositions.js";
import type { RinksByLanguage } from "../services/rinkStore.js";
import type { Rink } from "../types/rink.js";
import { cleanText, fetchRinksPage, logToCheck } from "./cityPage.js";
import { fromMontrealTime } from "./montrealTime.js";

const SITE_URL = "https://cotesaintluc.org";

type Language = "en" | "fr";
type Texts = Readonly<Record<Language, string>>;

/** The city's page about its rinks in each language */
export const COTE_SAINT_LUC_URLS: Texts = {
  en: `${SITE_URL}/en/parks-and-facilities/winter-sites/`,
  fr: `${SITE_URL}/fr/parcs-et-installations/sites-hivernaux/`,
};

/** The table's columns. If they change, its words could mean something else. */
const COLUMNS = "Lieu • Location, Installation • Facility, État • Status";

const OPEN = ["bon", "good"];
const CLOSED = ["fermé", "closed"];

/** The headings of the lists under the table, which say more than its "Patinoire / Ice rink" */
const WITH_BOARDS: Texts = { en: "Rinks with boards", fr: "Patinoires avec bandes" };
const WITHOUT_BOARDS: Texts = { en: "Rinks without boards", fr: "Patinoires sans bandes" };

/** How the addresses of the city's pages about parks start */
const PARK_PAGES: Texts = { en: `${SITE_URL}/en/place/`, fr: `${SITE_URL}/fr/lieu/` };

/** The whole address of one of those pages */
const PARK_PAGE = /^https:\/\/cotesaintluc\.org\/(en\/place|fr\/lieu)\/[\w-]+\/$/;

/** Where the park is, on that page */
const PARK_COORDINATES =
  /itemprop="latitude" content="(-?[\d.]+)">\s*<meta itemprop="longitude" content="(-?[\d.]+)"/;

/** What the table doesn't say about a place */
interface Place {
  readonly name: Texts;
  readonly address: Texts;
  readonly type: Texts;
  /** How the address of the city's page about it ends */
  readonly cityPageName: Texts;
  /** How its address on our site ends */
  readonly pageName: Texts;
  readonly lat: number;
  readonly lng: number;
}

/**
 * The places by what the table calls them, checked by hand on 2026-12-29: every position is inside the
 * park on OpenStreetMap, or for Richard Schwartz Park, next to its playgrounds. The city's was outside
 * Irving Singerman Park. The addresses are from its pages about the parks. Places that aren't here are
 * where the city says (see getNewPlaces).
 */
const PLACES: Readonly<Record<string, Place>> = {
  "Parc Trudeau Park : Annexe • Annex": {
    name: { en: "Trudeau Park: Annex", fr: "Parc Trudeau : Annexe" },
    address: { en: "6985 Mackle Road", fr: "6985, chemin Mackle" },
    type: WITH_BOARDS,
    cityPageName: { en: "annex", fr: "annexe" },
    pageName: { en: "trudeau-park-annex", fr: "parc-trudeau-annexe" },
    ...{ lat: 45.47372, lng: -73.67058 },
  },
  "Parc Trudeau Park : Lac du Centenaire / Centennial Lake": {
    name: { en: "Trudeau Park: Centennial Lake", fr: "Parc Trudeau : Lac du Centenaire" },
    address: { en: "6975 Mackle Road", fr: "6975, chemin Mackle" }, // The park's
    type: WITHOUT_BOARDS,
    cityPageName: { en: "pierre-elliott-trudeau-park", fr: "parc-pierre-elliott-trudeau" },
    pageName: { en: "trudeau-park-centennial-lake", fr: "parc-trudeau-lac-du-centenaire" },
    ...{ lat: 45.47464, lng: -73.67168 }, // The city doesn't say where it is
  },
  "Parc Irving Singerman Park": {
    name: { en: "Irving Singerman Park", fr: "Parc Irving Singerman" },
    address: { en: "5564 Robinson Avenue", fr: "5564, avenue Robinson" },
    type: WITHOUT_BOARDS,
    cityPageName: { en: "singerman-park", fr: "parc-singerman" },
    pageName: { en: "singerman-park", fr: "parc-singerman" },
    ...{ lat: 45.47229, lng: -73.65296 },
  },
  "Parc Richard Schwartz Park": {
    name: { en: "Richard Schwartz Park", fr: "Parc Richard Schwartz" },
    address: {
      en: "Côte-Saint-Luc Road / Smart Avenue",
      fr: "Chemin de la Côte-Saint-Luc / avenue Smart",
    },
    type: WITH_BOARDS,
    cityPageName: { en: "richard-schwartz-park", fr: "parc-richard-schwartz" },
    pageName: { en: "richard-schwartz-park", fr: "parc-richard-schwartz" },
    ...{ lat: 45.45797, lng: -73.66625 },
  },
  "Parc Rembrandt Park": {
    name: { en: "Rembrandt Park", fr: "Parc Rembrandt" },
    address: { en: "Rembrandt Avenue", fr: "Avenue Rembrandt" },
    type: WITHOUT_BOARDS,
    cityPageName: { en: "rembrandt-park", fr: "parc-rembrandt" },
    pageName: { en: "rembrandt-park", fr: "parc-rembrandt" },
    ...{ lat: 45.47665, lng: -73.65876 },
  },
  "Parc Kirwan Park": {
    name: { en: "Kirwan Park", fr: "Parc Kirwan" },
    address: { en: "5732 Wentworth Avenue", fr: "5732, avenue Wentworth" },
    type: WITHOUT_BOARDS,
    cityPageName: { en: "kirwan-park", fr: "parc-kirwan" },
    pageName: { en: "kirwan-park", fr: "parc-kirwan" },
    ...{ lat: 45.45883, lng: -73.67644 },
  },
};

/** A row of the table */
interface Row {
  readonly location: string;
  readonly facility: string;
  readonly status: string;
}

/** What one of the two pages says */
interface Page {
  readonly updatedRaw: string;
  readonly lastUpdated: Date | null;
  readonly rinks: readonly Row[];
  /** Its links to the city's pages about parks */
  readonly parkLinks: readonly { readonly text: string; readonly url: string }[];
}

/**
 * Reads when the table was updated, like "29/12/2026". The city doesn't say the time, so this is the
 * start of that day (see hasNoTime in rinkText.ts). Null if it is written in another way.
 */
function parseUpdated(text: string): Date | null {
  const [, day, month, year] = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) ?? [];
  return year && Number(month) <= 12
    ? fromMontrealTime(Number(year), Number(month) - 1, Number(day), 0, 0)
    : null;
}

/**
 * Reads a page. Its table also has a row for the date, and one for the toboggan hill. Throws if the table
 * isn't like it was when this was written, rather than show what may be wrong.
 */
function parsePage(html: string): Page {
  const root = parse(html);
  const table = root.querySelectorAll("table").find((element) => {
    const columns = element.querySelectorAll("th").map((cell) => cleanText(cell.textContent));
    return columns.join(", ") === COLUMNS;
  });
  const rows = (table?.querySelectorAll("tbody tr") ?? []).map((row): Row => {
    const cells = row.querySelectorAll("td").map((cell) => cleanText(cell.textContent));
    const [location = "", facility = "", status = ""] = cells;
    return { location, facility, status };
  });
  const updatedRaw = rows.find(({ location, facility }) => !location && !facility)?.status;
  if (!updatedRaw) {
    throw new Error("Can't read Côte-Saint-Luc's table: it has other columns, or no date");
  }

  const rinks = rows.filter(({ facility }) => /patinoire|rink/i.test(facility));
  const unclear = rinks.find(({ location, status }) => !location || !status);
  if (unclear) {
    throw new Error(`Can't read a row of Côte-Saint-Luc's table: ${JSON.stringify(unclear)}`);
  }
  const parkLinks = root
    .querySelectorAll("a")
    .map((link) => ({ text: cleanText(link.textContent), url: link.getAttribute("href") ?? "" }))
    .filter(({ text, url }) => text !== "" && PARK_PAGE.test(url));
  return { updatedRaw, lastUpdated: parseUpdated(updatedRaw), rinks, parkLinks };
}

/**
 * Gets one language's part of a text like "Bon / Good", or all of it if it isn't written like that.
 */
function getPart(text: string, lang: Language): string {
  const parts = text.split(" / ");
  return (parts.length === 2 ? parts[lang === "fr" ? 0 : 1] : undefined) ?? text;
}

function isOneOf(status: string, words: readonly string[]): boolean {
  return status.split(" / ").every((part) => words.includes(part.toLowerCase()));
}

interface NewPlace extends Pick<Place, "pageName" | "lat" | "lng"> {
  /** The city's pages about it */
  readonly links: Texts;
}

/**
 * Finds where new places are, from the city's page about their park, if the lists under the table link to
 * it: "Kirwan Park" is in "Parc Kirwan Park". The others are left out. If only one language has a link,
 * both use it.
 */
async function getNewPlaces(
  rinks: readonly Row[],
  pages: Readonly<Record<Language, Page>>
): Promise<ReadonlyMap<string, NewPlace>> {
  const newLocations = new Set(
    rinks.map(({ location }) => location).filter((name) => !PLACES[name])
  );
  const linksByLocation = new Map<string, Texts>();
  for (const location of newLocations) {
    const [en, fr] = [pages.en, pages.fr].map(
      ({ parkLinks }) => parkLinks.find(({ text }) => location.includes(text))?.url
    );
    const link = en ?? fr;
    if (link !== undefined) {
      linksByLocation.set(location, { en: link, fr: fr ?? link });
    }
  }

  const found = new Map<string, NewPlace>();
  if (newLocations.size === 0) {
    return found;
  }
  const positions = await getPositions(
    [...new Set([...linksByLocation.values()].flatMap(({ en, fr }) => [en, fr]))],
    PARK_COORDINATES
  );
  for (const location of newLocations) {
    const links = linksByLocation.get(location);
    const position = links && (positions[links.en] ?? positions[links.fr]);
    if (!position?.checked) {
      const where = position ? "where the city says" : "not on the map";
      logToCheck(
        `Côte-Saint-Luc has a new place, which is ${where}: "${location}" ${links?.en ?? ""}`
      );
    }
    if (links && position) {
      const getName = (link: string): string => link.split("/").at(-2) ?? "";
      const pageName = { en: getName(links.en), fr: getName(links.fr) };
      found.set(location, { links, pageName, lat: position.lat, lng: position.lng });
    }
  }
  return found;
}

/**
 * Makes a rink from its row. New places keep the table's words, in both languages.
 */
function makeRink(
  { location, facility, status }: Row,
  { updatedRaw, lastUpdated }: Page,
  newPlaces: ReadonlyMap<string, NewPlace>,
  lang: Language
): Rink {
  const known = PLACES[location];
  const newPlace = newPlaces.get(location);
  const place = known ?? newPlace;
  const link = known ? `${PARK_PAGES[lang]}${known.cityPageName[lang]}/` : newPlace?.links[lang];
  const iceStatus = getPart(status, lang);
  return {
    type: known?.type[lang] ?? getPart(facility, lang),
    iceStatus,
    // The city's word for the status is also about the ice, unless it is closed
    ...(isOneOf(status, CLOSED) ? {} : { iceCondition: iceStatus }),
    lastUpdatedRaw: updatedRaw,
    lastUpdated,
    isOpen: isOneOf(status, OPEN),
    name: known?.name[lang] ?? location,
    hyperlink: link ?? COTE_SAINT_LUC_URLS[lang],
    address: known?.address[lang] ?? "",
    city: "Côte-Saint-Luc",
    source: "cote-saint-luc",
    ...(place ? { pageName: place.pageName[lang], lat: place.lat, lng: place.lng } : {}),
  };
}

/**
 * Fetches Côte-Saint-Luc's rinks in both languages, with their positions. Throws a CityUnreachableError if
 * its site can't be reached, or another error if its pages can't be understood.
 *
 * Its two pages have the same table, but the site sometimes answers with an old copy: on 2026-12-29, the
 * English one was from 4 days before. So this reads both, and uses the one with the latest date.
 */
export async function getCoteSaintLucRinks(): Promise<RinksByLanguage> {
  const read = async (url: string): Promise<Page> => parsePage(await fetchRinksPage(url));
  const [en, fr] = await Promise.all([read(COTE_SAINT_LUC_URLS.en), read(COTE_SAINT_LUC_URLS.fr)]);
  const page = Number(en.lastUpdated) > Number(fr.lastUpdated) ? en : fr;
  console.info(`[FETCH] Read ${page.rinks.length} rinks of Côte-Saint-Luc`);

  const statuses = new Set(page.rinks.map(({ status }) => status));
  for (const status of statuses) {
    if (!isOneOf(status, OPEN) && !isOneOf(status, CLOSED)) {
      logToCheck(`Côte-Saint-Luc has a new status, which counts as closed: "${status}"`);
    }
  }
  const newPlaces = await getNewPlaces(page.rinks, { en, fr });
  const makeRinks = (lang: Language): readonly Rink[] =>
    page.rinks.map((row) => makeRink(row, page, newPlaces, lang));
  return { en: makeRinks("en"), fr: makeRinks("fr") };
}
