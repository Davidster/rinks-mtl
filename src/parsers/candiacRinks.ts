/**
 * Reads the rinks of Candiac. Its page about them has one small table, with a date and time for each rink.
 * The city's site is only in French.
 */

import { parse } from "node-html-parser";
import { simplifyForSearch } from "../public/rinkFilters.js";
import { getPositions } from "../services/parkPositions.js";
import type { RinksByLanguage } from "../services/rinkStore.js";
import type { Rink } from "../types/rink.js";
import { cleanText, fetchRinksPage, logToCheck } from "./cityPage.js";
import { fromMontrealTimeWithoutYear, getMonth } from "./montrealTime.js";

const SITE_URL = "https://candiac.ca";
const RINKS_URL = `${SITE_URL}/patinoires-et-glissades`;

/** The city's page about its rinks in each language */
export const CANDIAC_URLS = { en: RINKS_URL, fr: RINKS_URL };

/** The table's columns. If they change, its words could mean something else. */
const COLUMNS = "Patinoires, Statut, Condition, Dernière mise à jour";

const OPEN = ["ouvert", "ouverte"];
const CLOSED = ["fermé", "fermée"];

/**
 * The table's simple words, which are the only ones that the English pages translate: anything longer could
 * be translated wrong, so it stays in French.
 */
const ENGLISH_WORDS: ReadonlyMap<string, string> = new Map([
  ...OPEN.map((word) => [word, "Open"] as const),
  ...CLOSED.map((word) => [word, "Closed"] as const),
  ["bonne", "Good"],
  ["mauvaise", "Poor"],
]);

/** What the city's interactive map loads about a park. The table links to the map with the park's number. */
const getMapUrl = (mapId: string): string => `${SITE_URL}/api/v1/location/${mapId}`;
const MAP_COORDINATES = /"position":\{"lat":(-?[\d.]+),"lng":(-?[\d.]+)\}/;

/** The headings under the table, which say what each rink is */
const WITH_BOARDS = "Patinoires naturelles avec bandes";
const RING = "Anneaux glacés";

/** What the table doesn't say about a place */
interface Place {
  readonly name: string;
  readonly address: string;
  readonly type: string;
  /** Its number on the city's map */
  readonly mapId: string;
  readonly lat: number;
  readonly lng: number;
}

/**
 * The places by what the table calls them, checked by hand on 2026-12-30. The rinks with boards and the
 * covered one are where OpenStreetMap has them. The rings are where the city's map has their park, which is
 * inside it on OpenStreetMap.
 */
const PLACES: Readonly<Record<string, Place>> = {
  "Parc André-J.-Côté": {
    name: "Parc André-J.-Côté",
    address: "112, boulevard Marie-Victorin",
    type: RING,
    mapId: "125",
    ...{ lat: 45.399706, lng: -73.527763 },
  },
  "Parc Champlain": {
    name: "Parc Champlain",
    address: "175, boulevard Champlain",
    type: WITH_BOARDS,
    mapId: "118",
    ...{ lat: 45.39027, lng: -73.52705 },
  },
  "Parc de Cherbourg": {
    name: "Parc de Cherbourg",
    address: "130, place de Chambord",
    type: RING,
    mapId: "119",
    ...{ lat: 45.382569, lng: -73.514835 },
  },
  "Parc de Deauville": {
    name: "Parc de Deauville",
    address: "90, avenue de Deauville",
    type: WITH_BOARDS,
    mapId: "120",
    ...{ lat: 45.38421, lng: -73.49239 },
  },
  "Parc Haendel (patinoire réfrigérée couverte)": {
    name: "Parc Haendel",
    address: "33, rue de Fribourg",
    type: "Patinoire réfrigérée couverte",
    mapId: "122",
    ...{ lat: 45.38478, lng: -73.51884 },
  },
  "Parc Montcalm": {
    name: "Parc Montcalm",
    address: "55, boulevard Montcalm Sud",
    type: WITH_BOARDS,
    mapId: "127",
    ...{ lat: 45.3858, lng: -73.50682 },
  },
};

/** A row of the table */
interface Row {
  readonly location: string;
  readonly status: string;
  readonly condition: string;
  readonly updated: string;
  /** The park's number on the city's map. Empty if the row has no link to it. */
  readonly mapId: string;
}

/**
 * Reads the table of rinks, but not the one of toboggan hills under it. Throws if it isn't like it was when
 * this was written, rather than show what may be wrong.
 */
function parsePage(html: string): readonly Row[] {
  const table = parse(html)
    .querySelectorAll("table")
    .find((element) => {
      const columns = element.querySelectorAll("thead td, thead th");
      return columns.map((cell) => cleanText(cell.textContent)).join(", ") === COLUMNS;
    });
  const rows = (table?.querySelectorAll("tbody tr") ?? []).map((row): Row => {
    const cells = row.querySelectorAll("td").map((cell) => cleanText(cell.textContent));
    const [location = "", status = "", condition = "", updated = ""] = cells;
    const link = row.querySelector("a")?.getAttribute("href") ?? "";
    return { location, status, condition, updated, mapId: link.match(/[?&]id=(\d+)/)?.[1] ?? "" };
  });
  if (rows.length === 0) {
    throw new Error("Can't find the table of rinks on Candiac's page");
  }
  const unclear = rows.find(({ location, status, updated }) => !location || !status || !updated);
  if (unclear) {
    throw new Error(`Can't read a row of Candiac's table: ${JSON.stringify(unclear)}`);
  }
  return rows;
}

/**
 * Reads when a rink was updated, like "16 Décembre 09:03". Null if it is written in another way.
 */
function parseUpdated(text: string): Date | null {
  const [, day, monthName = "", hour, minute] =
    text.match(/^(\d{1,2})(?:er)? (\S+) (\d{1,2}):(\d\d)$/i) ?? [];
  const month = getMonth(monthName);
  return month === undefined
    ? null
    : fromMontrealTimeWithoutYear(month, Number(day), Number(hour), Number(minute));
}

function isOneOf(status: string, words: readonly string[]): boolean {
  return words.includes(status.toLowerCase());
}

/**
 * Logs the table's words that we don't know, until someone adds them here.
 */
function logNewWords(rows: readonly Row[]): void {
  for (const status of new Set(rows.map((row) => row.status))) {
    if (!isOneOf(status, OPEN) && !isOneOf(status, CLOSED)) {
      logToCheck(`Candiac has a new status, which counts as closed: "${status}"`);
    }
  }
  const shown = rows.filter(({ status, condition }) => condition && isOneOf(status, OPEN));
  for (const condition of new Set(shown.map((row) => row.condition))) {
    if (!ENGLISH_WORDS.has(condition.toLowerCase())) {
      logToCheck(`Candiac has a new condition, which is in French on both pages: "${condition}"`);
    }
  }
}

type Position = Pick<Place, "lat" | "lng">;

/**
 * Finds where new places are, by what the table calls them, and logs them until someone checks them. They
 * are with our other rinks in the same park, or else where the city's map has the park.
 */
async function getNewPositions(rows: readonly Row[]): Promise<ReadonlyMap<string, Position>> {
  const found = new Map<string, Position>();
  const newRows = rows.filter(({ location }) => !PLACES[location]);
  if (newRows.length === 0) {
    return found;
  }
  const findPark = (mapId: string): Place | undefined =>
    Object.values(PLACES).find((place) => place.mapId === mapId);
  const onMap = await getPositions(
    newRows.flatMap(({ mapId }) => (mapId && !findPark(mapId) ? [getMapUrl(mapId)] : [])),
    MAP_COORDINATES
  );
  for (const { location, mapId } of newRows) {
    const park = findPark(mapId);
    const position = park ?? onMap[getMapUrl(mapId)];
    if (position) {
      found.set(location, { lat: position.lat, lng: position.lng });
    }
    if (park || !onMap[getMapUrl(mapId)]?.checked) {
      const where = park
        ? `with ${park.name}`
        : position
          ? "where the city says"
          : "not on the map";
      logToCheck(`Candiac has a new place, which is ${where}: "${location}" ${getMapUrl(mapId)}`);
    }
  }
  return found;
}

/**
 * Makes a rink from its row. New places keep the table's words, and are only in the list if we don't know
 * where they are.
 */
function makeRink(
  { location, status, condition, updated }: Row,
  newPositions: ReadonlyMap<string, Position>,
  lang: "en" | "fr"
): Rink {
  const place = PLACES[location];
  const name = place?.name ?? location;
  const { lat, lng } = place ?? newPositions.get(location) ?? {};
  const translate = (word: string): string =>
    lang === "en" ? (ENGLISH_WORDS.get(word.toLowerCase()) ?? word) : word;
  const isOpen = isOneOf(status, OPEN);
  return {
    type: place?.type ?? "Patinoire",
    iceStatus: translate(status),
    // Every closed rink's is "Mauvaise", even in summer
    ...(condition && isOpen ? { iceCondition: translate(condition) } : {}),
    lastUpdatedRaw: updated,
    lastUpdated: parseUpdated(updated),
    isOpen,
    name,
    hyperlink: CANDIAC_URLS[lang],
    address: place?.address ?? "",
    city: "Candiac",
    source: "candiac",
    pageName: simplifyForSearch(name)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
    ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
  };
}

/**
 * Fetches Candiac's rinks, for the pages in both languages. Throws a CityUnreachableError if its site can't
 * be reached, or another error if its page can't be understood.
 */
export async function getCandiacRinks(): Promise<RinksByLanguage> {
  const rows = parsePage(await fetchRinksPage(RINKS_URL));
  console.info(`[FETCH] Read ${rows.length} rinks of Candiac`);
  logNewWords(rows);
  const newPositions = await getNewPositions(rows);
  return {
    en: rows.map((row) => makeRink(row, newPositions, "en")),
    fr: rows.map((row) => makeRink(row, newPositions, "fr")),
  };
}
