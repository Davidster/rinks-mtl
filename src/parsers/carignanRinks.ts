/**
 * Reads the rinks of Carignan. Its page about them only has colored circles, but its site also publishes the
 * same list as JSON, with the statuses in words. It never says when they were updated, and is only in French.
 */

import { simplifyForSearch } from "../public/rinkFilters.js";
import type { RinksByLanguage } from "../services/rinkStore.js";
import type { Rink } from "../types/rink.js";
import { cleanText, fetchCityPage, fetchRinksPage, logToCheck } from "./cityPage.js";

const SITE_URL = "https://www.carignan.quebec";
const RINKS_URL = `${SITE_URL}/loisirs-et-culture/installations-recreatives/patinoires/`;

/** The city's page about its rinks in each language */
export const CARIGNAN_URLS = { en: RINKS_URL, fr: RINKS_URL };

/** The same list as on that page, and whether the snow is being cleared. Without a number, it stops at 10. */
export const CARIGNAN_LIST_URL = `${SITE_URL}/wp-json/wp/v2/installation?per_page=100`;

/** The city's interactive map, which has every park's position in its HTML */
export const CARIGNAN_MAP_URL = `${SITE_URL}/ma-ville/informations/carte-interactive/`;

const MAP_TIME_LIMIT_MS = 10 * 1000;

/** A place in that HTML. Those without a position have null instead of the numbers. */
const MAP_PLACE =
  /"title": ("(?:[^"\\]|\\.)*"),[^{}]*?"latitude": (-?[\d.]+),\s*"longitude": (-?[\d.]+)/g;

const OPEN = ["ouvert", "ouverte"];
const CLOSED = ["fermé", "fermée"];
const UNDER_REPAIR = ["réparation"];

/**
 * The simple words, which are the only ones that the English pages translate: anything longer could be
 * translated wrong, so it stays in French.
 */
const ENGLISH_WORDS: ReadonlyMap<string, string> = new Map([
  ...OPEN.map((word) => [word, "Open"] as const),
  ...CLOSED.map((word) => [word, "Closed"] as const),
  ...UNDER_REPAIR.map((word) => [word, "Under repair"] as const),
]);

/** What the city calls most of its rinks, on its page about parks */
const LIT_RINK = "Patinoire éclairée";

interface Place {
  readonly name: string;
  readonly address: string;
  readonly type: string;
  readonly lat: number;
  readonly lng: number;
}

/**
 * The places by what the city's list calls them, checked by hand on 2027-01-02. The positions are from the
 * city's map, and inside the parks on OpenStreetMap. Only the covered rink's is ours: the middle of its roof,
 * since the city's was on the school's land, 50 m away.
 */
const PLACES: Readonly<Record<string, Place>> = {
  "Patinoire du Centre multifonctionnel": {
    name: "Parc du Centre-multifonctionnel",
    address: "1559, rue de l'École",
    type: "Patinoire couverte et réfrigérée",
    ...{ lat: 45.46152, lng: -73.342219 },
  },
  "Patinoire du parc du Domaine": {
    name: "Parc du Domaine",
    address: "Rue Jacques-De Chambly",
    type: LIT_RINK,
    ...{ lat: 45.436276, lng: -73.372006 },
  },
  "Patinoire du parc Forget": {
    name: "Parc Forget",
    address: "Rue Marie-Dubois / rue Pierre-Hudon",
    type: LIT_RINK,
    ...{ lat: 45.442952, lng: -73.345983 },
  },
  "Patinoire du parc Genest": {
    name: "Parc Genest",
    address: "Rue des Tulipes / rue des Deux-Rivières",
    type: LIT_RINK,
    ...{ lat: 45.479149, lng: -73.279244 },
  },
  "Patinoire du parc Henriette": {
    name: "Parc Henriette",
    address: "Face au 2211, rue Henriette",
    type: LIT_RINK,
    ...{ lat: 45.44889, lng: -73.323332 },
  },
};

/** What the city's list says about a rink */
interface Item {
  readonly title: string;
  readonly status: string;
  readonly address: string;
}

/**
 * Gets one of an item's texts. Empty if it has none.
 */
function getText(item: unknown, key: string): string {
  if (typeof item !== "object" || item === null) {
    return "";
  }
  const value: unknown = Object.entries(item).find(([name]) => name === key)?.[1];
  return typeof value === "string" ? cleanText(value) : "";
}

/**
 * Reads the rinks in the city's list, but not its other items. Throws if it isn't like it was when this was
 * written, rather than show what may be wrong.
 */
function parseList(json: string): readonly Item[] {
  const list: unknown = JSON.parse(json);
  const items = (Array.isArray(list) ? list : [])
    .filter((item) => getText(item, "type_installation") === "patinoire")
    .map((item): Item => ({
      title: getText(item, "titre"),
      status: getText(item, "etat"),
      address: getText(item, "adresse"),
    }));
  if (items.length === 0) {
    throw new Error("Can't find the rinks in Carignan's list");
  }
  const unclear = items.find(({ title, status }) => !title || !status);
  if (unclear) {
    throw new Error(`Can't read a rink in Carignan's list: ${JSON.stringify(unclear)}`);
  }
  return items;
}

function isOneOf(status: string, words: readonly string[]): boolean {
  return words.includes(status.toLowerCase());
}

function logNewStatuses(items: readonly Item[]): void {
  for (const status of new Set(items.map((item) => item.status))) {
    if (!ENGLISH_WORDS.has(status.toLowerCase())) {
      logToCheck(`Carignan has a new status, which counts as closed: "${status}"`);
    }
  }
}

type Position = Pick<Place, "lat" | "lng">;

/**
 * Gets the positions on the city's map, by the places' simplified names. Empty if that fails, since the rinks
 * are worth showing without it.
 */
async function getMapPositions(): Promise<ReadonlyMap<string, Position>> {
  try {
    const page = await fetchCityPage(CARIGNAN_MAP_URL, AbortSignal.timeout(MAP_TIME_LIMIT_MS));
    return new Map(
      [...page.matchAll(MAP_PLACE)].map(([, title = '""', lat, lng]) => [
        simplifyForSearch(String(JSON.parse(title))),
        { lat: Number(lat), lng: Number(lng) },
      ])
    );
  } catch (error) {
    console.error("[FETCH] Can't read Carignan's map:", error);
    return new Map();
  }
}

/**
 * Finds where new places are, by their title, and logs them until someone checks them and adds them to PLACES.
 * The map has the parks, so "Patinoire du parc Forget" is where "Parc Forget" is.
 */
async function getNewPositions(items: readonly Item[]): Promise<ReadonlyMap<string, Position>> {
  const found = new Map<string, Position>();
  const newItems = items.filter(({ title }) => !PLACES[title]);
  if (newItems.length === 0) {
    return found;
  }
  const onMap = await getMapPositions();
  for (const { title } of newItems) {
    const position = onMap.get(
      simplifyForSearch(title).replace(/^patinoire (du |de la |de )?/, "")
    );
    if (position) {
      found.set(title, position);
    }
    const where = position ? "where the city's map says" : "not on the map";
    logToCheck(`Carignan has a new place, which is ${where}: "${title}" ${CARIGNAN_MAP_URL}`);
  }
  return found;
}

/**
 * Makes a rink from the city's list. New places keep its words, and are only in our list if we don't know
 * where they are.
 */
function makeRink(
  { title, status, address }: Item,
  newPositions: ReadonlyMap<string, Position>,
  lang: "en" | "fr"
): Rink {
  const place = PLACES[title];
  const name = place?.name ?? title;
  const { lat, lng } = place ?? newPositions.get(title) ?? {};
  const iceStatus = lang === "en" ? (ENGLISH_WORDS.get(status.toLowerCase()) ?? status) : status;
  return {
    type: place?.type ?? "Patinoire",
    iceStatus,
    // Says why a rink counts as closed, like "Réparation"
    ...(isOneOf(status, [...OPEN, ...CLOSED]) ? {} : { iceCondition: iceStatus }),
    lastUpdatedRaw: "",
    lastUpdated: null,
    isOpen: isOneOf(status, OPEN),
    name,
    hyperlink: CARIGNAN_URLS[lang],
    address: place?.address ?? address,
    city: "Carignan",
    source: "carignan",
    pageName: simplifyForSearch(name)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
    ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
  };
}

/**
 * Fetches Carignan's rinks, for the pages in both languages. Throws a CityUnreachableError if its site can't
 * be reached, or another error if its list can't be understood.
 */
export async function getCarignanRinks(): Promise<RinksByLanguage> {
  const items = parseList(await fetchRinksPage(CARIGNAN_LIST_URL));
  console.info(`[FETCH] Read ${items.length} rinks of Carignan`);
  logNewStatuses(items);
  const newPositions = await getNewPositions(items);
  return {
    en: items.map((item) => makeRink(item, newPositions, "en")),
    fr: items.map((item) => makeRink(item, newPositions, "fr")),
  };
}
