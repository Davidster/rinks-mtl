/**
 * Finds where the rinks are. The city's page about each park has its coordinates, which are the same
 * in both languages. The addresses in its listing aren't: some are wrong, or just a street's name.
 */

import { existsSync, readFileSync, writeFileSync } from "fs";
import { fetchCityPage, logToCheck } from "../parsers/cityPage.js";
import { parseMontrealRinks } from "../parsers/montrealRinks.js";
import { distanceKm } from "../public/mapGeometry.js";
import type { Rink } from "../types/rink.js";
import type { RinksByLanguage } from "./rinkStore.js";

/** The positions found so far, by the address of the city's page. In the repo, so most are known. */
const POSITIONS_FILE = "park_positions.json";

// New rinks and conditions aren't shown until this is done, so all new parks together get this long
const TIME_LIMIT_MS = 3000;
const PAGES_AT_ONCE = 5;

// Some parks' refrigerated rinks have a page of their own. Different parks are over 250 m apart.
const SAME_PLACE_KM = 0.1;

interface Position {
  readonly lat: number;
  readonly lng: number;
  /** When it was checked (see AGENTS.md). New ones aren't. */
  readonly checked?: string;
}

type Positions = Readonly<Record<string, Position>>;

// The middle of these parks' refrigerated rinks, on OpenStreetMap
const CDN_NDG = { lat: 45.47221, lng: -73.63895 };
const DE_MESY = { lat: 45.52897, lng: -73.71728 };
const FRANCOIS_PERRAULT = { lat: 45.56307, lng: -73.60137 };
const LE_CARIGNAN = { lat: 45.61009, lng: -73.61531 };

/**
 * Rinks that aren't where the city's coordinates are, by the end of their page's address in each language. If
 * a park's refrigerated rink has its own page, both need the same position to share a dot there.
 */
const CORRECTED_POSITIONS: Positions = {
  "parc-du-mont-royal": { lat: 45.49841740000001, lng: -73.59908039999999 },
  "parc-jeanne-mance": { lat: 45.51741, lng: -73.58817 },
  "parc-des-roseraies": { lat: 45.59283, lng: -73.55565 },
  "patinoire-de-gaspe": { lat: 45.52832, lng: -73.59851 },
  "de-gaspe-skating-rink": { lat: 45.52832, lng: -73.59851 },
  "patinoire-refrigeree-bleu-blanc-bouge-de-cdn-ndg": CDN_NDG,
  "bleu-blanc-bouge-refrigerated-outdoor-skating-rink-cdn-ndg": CDN_NDG,
  "patinoire-refrigeree-bleu-blanc-bouge-du-parc-de-mesy": DE_MESY,
  "parc-de-mesy-bleu-blanc-bouge-skating-rink": DE_MESY,
  "parc-francois-perrault": FRANCOIS_PERRAULT,
  "patinoire-refrigeree-bleu-blanc-bouge-du-parc-francois-perrault": FRANCOIS_PERRAULT,
  "parc-francois-perrault-bleu-blanc-bouge-refrigerated-rink": FRANCOIS_PERRAULT,
  "parc-le-carignan": LE_CARIGNAN,
  "patinoire-refrigeree-bleu-blanc-bouge-du-parc-le-carignan": LE_CARIGNAN,
  "parc-le-carignan-bleu-blanc-bouge-skating-rink": LE_CARIGNAN,
};

function loadPositions(): Positions {
  if (!existsSync(POSITIONS_FILE)) {
    return {};
  }
  try {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    return JSON.parse(readFileSync(POSITIONS_FILE, "utf8")) as Positions;
  } catch (error) {
    console.error("Error loading the parks' positions:", error);
    return {};
  }
}

function savePositions(positions: Positions): void {
  const sorted = Object.entries(positions).sort(([a], [b]) => a.localeCompare(b));
  try {
    writeFileSync(POSITIONS_FILE, `${JSON.stringify(Object.fromEntries(sorted), null, 2)}\n`);
  } catch (error) {
    console.error("Error saving the parks' positions:", error);
  }
}

/** Montreal's coordinates of a park, on its page about it */
const MONTREAL_COORDINATES =
  /"geo":\s*\{[^}]*"latitude":\s*"?(-?[\d.]+)"?,\s*"longitude":\s*"?(-?[\d.]+)/;

/**
 * Reads the coordinates on a city's page about a park. Null if it has none around Montreal.
 */
function parsePosition(html: string, coordinates: RegExp): Position | null {
  const [, lat, lng] = html.match(coordinates) ?? [];
  const position = { lat: Number(lat), lng: Number(lng) };
  const isAroundMontreal =
    Math.abs(position.lat - 45.55) < 0.25 && Math.abs(position.lng + 73.7) < 0.4;
  return isAroundMontreal ? position : null;
}

async function fetchPosition(
  url: string,
  coordinates: RegExp,
  signal: AbortSignal
): Promise<Position | null> {
  try {
    const position = parsePosition(await fetchCityPage(url, signal), coordinates);
    console.info(`[POSITION] ${url}: ${position ? "found" : "the page has no coordinates"}`);
    return position;
  } catch (error) {
    console.error(`[POSITION] Failed to fetch ${url}:`, error);
    return null;
  }
}

/**
 * Finds the positions of parks. The ones that fail or that there is no time for are left out, and
 * tried again the next time.
 * @param urls - The city's pages about the parks
 * @param coordinates - Finds the latitude and the longitude in those pages
 */
export async function getPositions(
  urls: readonly string[],
  coordinates = MONTREAL_COORDINATES
): Promise<Positions> {
  const known = loadPositions();
  const newUrls = [...new Set(urls)].filter((url) => !known[url]);
  const found: Record<string, Position> = {};
  const signal = AbortSignal.timeout(TIME_LIMIT_MS);
  for (let i = 0; i < newUrls.length && !signal.aborted; i += PAGES_AT_ONCE) {
    await Promise.all(
      newUrls.slice(i, i + PAGES_AT_ONCE).map(async (url) => {
        const position = await fetchPosition(url, coordinates, signal);
        if (position) {
          found[url] = position;
        }
      })
    );
  }
  if (Object.keys(found).length > 0) {
    // Another city's may have been saved in the meantime
    savePositions({ ...loadPositions(), ...found });
  }
  return { ...known, ...found };
}

/**
 * Moves rinks that are almost at the same place to the same position, so that they share a dot. The
 * result doesn't depend on the rinks' order, which differs between the languages.
 */
function mergeClosePlaces(rinks: readonly Rink[]): readonly Rink[] {
  const positions = rinks
    .flatMap(({ lat, lng }) => (lat !== undefined && lng !== undefined ? [{ lat, lng }] : []))
    .sort((a, b) => a.lat - b.lat || a.lng - b.lng);
  return rinks.map((rink) => {
    const { lat, lng } = rink;
    return lat !== undefined && lng !== undefined
      ? { ...rink, ...positions.find((place) => distanceKm(place, { lat, lng }) <= SAME_PLACE_KM) }
      : rink;
  });
}

/**
 * Logs the parks whose position nobody has checked, or that aren't on the map. Every park has a page in each
 * language, and both are logged.
 */
function logNewPlaces(rinks: readonly Rink[], positions: Positions): void {
  const names = new Map(rinks.map(({ hyperlink, name }) => [hyperlink, name]));
  for (const [url, name] of names) {
    const position = positions[url];
    if (!position?.checked) {
      const where = position ? "where the city says" : "not on the map";
      logToCheck(`Montréal has a new place, which is ${where}: ${name} ${url}`);
    }
  }
}

/**
 * Fetches the rinks in both languages, with their positions.
 */
export async function getRinksWithPositions(): Promise<RinksByLanguage> {
  const { rinksEn, rinksFr } = await parseMontrealRinks();
  const positions = await getPositions([...rinksFr, ...rinksEn].map((rink) => rink.hyperlink));
  logNewPlaces([...rinksFr, ...rinksEn], positions);
  const addPosition = (rink: Rink): Rink => {
    const park = rink.hyperlink.split("/").at(-1) ?? "";
    const position = CORRECTED_POSITIONS[park] ?? positions[rink.hyperlink];
    return { ...rink, lat: position?.lat, lng: position?.lng };
  };
  return {
    en: mergeClosePlaces(rinksEn.map(addPosition)),
    fr: mergeClosePlaces(rinksFr.map(addPosition)),
  };
}
