/**
 * Reads the rinks of Pointe-Claire. Its page about them loads the table from another address, whose
 * number can change, so that address is read from the page every time.
 */

import { parse, type HTMLElement } from "node-html-parser";
import type { RinksByLanguage } from "../services/rinkStore.js";
import type { Rink } from "../types/rink.js";
import { fetchRinksPage } from "./cityPage.js";
import { fromMontrealTime, getMonth } from "./montrealTime.js";

const SITE_URL = "https://www.pointe-claire.ca";

type Language = "en" | "fr";

/** The city's page about its rinks in each language */
export const POINTE_CLAIRE_URLS: Readonly<Record<Language, string>> = {
  en: `${SITE_URL}/en/culture-sports-and-recreation/parks-and-outdoor-facilities/outdoor-rinks`,
  fr: `${SITE_URL}/bibliotheque-culture-sports-et-loisirs/parcs-et-installations-exterieures/patinoires-exterieures`,
};

/** The table's columns. If they change, its words could mean something else. */
const COLUMNS: Readonly<Record<Language, string>> = {
  en: "Location, Status, Rink",
  fr: "Emplacement, Statut, Patinoire",
};

const OPEN: Readonly<Record<Language, string>> = { en: "open", fr: "ouvert" };

/** What the table doesn't say about a place */
interface Place {
  /** Part of its link in the table, which is the same in both languages */
  readonly link: string;
  /** How its address on our site ends. Like on the city's page about the park. */
  readonly pageName: Readonly<Record<Language, string>>;
  readonly lat: number;
  readonly lng: number;
}

/**
 * Checked by hand on 2026-12-29: every park's position is inside it on OpenStreetMap. Those on the
 * city's pages are next to the park for 4 of them, and 240 m away for Cedar Park Heights.
 */
const PLACES: readonly Place[] = [
  {
    // On a municipal lot, at 20, avenue Cartier. The table links to Google Maps instead.
    link: "/263+Chemin+du+Bord-du-Lac",
    pageName: { en: "village-skating-oval", fr: "anneau-de-glace-du-village" },
    ...{ lat: 45.42971, lng: -73.82379 },
  },
  {
    link: "/parc-valois",
    pageName: { en: "valois-park", fr: "parc-valois" },
    ...{ lat: 45.45246, lng: -73.79406 },
  },
  {
    link: "/parc-seigniory",
    pageName: { en: "seigniory-park", fr: "parc-seigniory" },
    ...{ lat: 45.45133, lng: -73.82953 },
  },
  {
    link: "/parc-northview",
    pageName: { en: "northview-park", fr: "parc-northview" },
    ...{ lat: 45.46263, lng: -73.8112 },
  },
  {
    link: "/parc-ovide",
    pageName: { en: "ovide-park", fr: "parc-ovide" },
    ...{ lat: 45.44411, lng: -73.80361 },
  },
  {
    link: "/parc-hermitage",
    pageName: { en: "hermitage-park", fr: "parc-hermitage" },
    ...{ lat: 45.46484, lng: -73.83889 },
  },
  {
    link: "/du-voyageur-park",
    pageName: { en: "du-voyageur-park", fr: "parc-du-voyageur" },
    ...{ lat: 45.46418, lng: -73.79103 },
  },
  {
    link: "/parc-clearpoint",
    pageName: { en: "clearpoint-park", fr: "parc-clearpoint" },
    ...{ lat: 45.43517, lng: -73.81862 },
  },
  {
    link: "/parc-cedar-park-heights",
    pageName: { en: "cedar-park-heights-park", fr: "parc-cedar-park-heights" },
    ...{ lat: 45.44595, lng: -73.82184 },
  },
  {
    link: "/parc-arthur-e-seguin",
    pageName: { en: "arthur-e-seguin-park", fr: "parc-arthur-e-seguin" },
    ...{ lat: 45.45708, lng: -73.80459 },
  },
  {
    link: "/parc-alexandre-bourgeau",
    pageName: { en: "alexandre-bourgeau-park", fr: "parc-alexandre-bourgeau" },
    ...{ lat: 45.4279, lng: -73.82294 },
  },
];

function clean(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Reads when the table was updated, like "December 26, 2026 at 4:00 p.m." or "28 décembre 2026 à
 * 21h43". Null if it is written in another way.
 */
function parseUpdated(text: string, lang: Language): Date | null {
  const [, first = "", second = "", year, hour, minute, half] =
    text.match(
      lang === "en"
        ? /^(\S+) (\d+), (\d{4}) at (\d+):(\d+) ([ap])\.?m/i
        : /^(\d+)(?:er)? (\S+) (\d{4}) à (\d+) ?h ?(\d+)$/i
    ) ?? [];
  const [monthName, day] = lang === "en" ? [first, second] : [second, first];
  const month = getMonth(monthName);
  if (month === undefined) {
    return null;
  }
  const hours = half ? (Number(hour) % 12) + (half.toLowerCase() === "p" ? 12 : 0) : Number(hour);
  return fromMontrealTime(Number(year), month, Number(day), hours, Number(minute));
}

/**
 * Finds the addresses that the page loads parts of itself from, other than its menus.
 */
function getPartUrls(html: string): readonly string[] {
  return parse(html)
    .querySelectorAll(".section-container [data-blitz-uri]")
    .map((element) => element.getAttribute("data-blitz-uri") ?? "")
    .filter((path) => /^\/[\w/-]+$/.test(path) && !path.startsWith("//"))
    .map((path) => SITE_URL + path);
}

/**
 * Reads the table. Its first column is only on the first rink of each place. Throws if the table isn't
 * like it was when this was written, rather than show what may be wrong.
 */
function parseTable(html: string, lang: Language): readonly Rink[] {
  const root = parse(html);
  const columns = root.querySelectorAll("th").map((cell) => clean(cell.textContent));
  const updatedRaw = clean(root.querySelector("span")?.textContent).replace(/^[^:]*: ?/, "");
  if (columns.join(", ") !== COLUMNS[lang] || !updatedRaw) {
    throw new Error(`Can't read Pointe-Claire's table: "${columns.join(", ")}" "${updatedRaw}"`);
  }

  const lastUpdated = parseUpdated(updatedRaw, lang);
  let placeCell: HTMLElement | undefined;
  return root.querySelectorAll("tbody tr").map((row) => {
    const cells = row.querySelectorAll("td");
    placeCell = cells.length === 3 ? cells[0] : placeCell;
    const link = placeCell?.querySelector("a");
    const name = clean(link?.textContent);
    const [status, type] = cells.slice(-2).map((cell) => clean(cell.textContent));
    if (!placeCell || !name || !status || !type || cells.length < 2) {
      throw new Error(`Can't read a row of Pointe-Claire's table: ${clean(row.textContent)}`);
    }
    const href = link?.getAttribute("href") ?? "";
    const place = PLACES.find((known) => href.includes(known.link));
    if (!place) {
      // It is still in the list, but not on the map
      console.warn(`[FETCH] Pointe-Claire has a new place, to add to PLACES: ${name} (${href})`);
    }
    return {
      type,
      iceStatus: status,
      lastUpdatedRaw: updatedRaw,
      lastUpdated,
      isOpen: status.toLowerCase() === OPEN[lang],
      name,
      hyperlink: POINTE_CLAIRE_URLS[lang],
      address: clean(placeCell.textContent).slice(name.length).trim(),
      city: "Pointe-Claire",
      source: "pointe-claire",
      ...(place ? { pageName: place.pageName[lang], lat: place.lat, lng: place.lng } : {}),
    };
  });
}

async function fetchRinks(lang: Language): Promise<readonly Rink[]> {
  const partUrls = getPartUrls(await fetchRinksPage(POINTE_CLAIRE_URLS[lang]));
  const parts = await Promise.all(partUrls.map(fetchRinksPage));
  const table = parts.find((html) => html.includes("<table"));
  if (table === undefined) {
    throw new Error(`Could not find the table of ${POINTE_CLAIRE_URLS[lang]}`);
  }
  return parseTable(table, lang);
}

/**
 * Fetches Pointe-Claire's rinks in both languages, with their positions. Throws a CityUnreachableError
 * if its site can't be reached, or another error if its pages can't be understood.
 */
export async function getPointeClaireRinks(): Promise<RinksByLanguage> {
  const [en, fr] = await Promise.all([fetchRinks("en"), fetchRinks("fr")]);
  console.info(`[FETCH] Read ${en.length} English and ${fr.length} French rinks of Pointe-Claire`);
  return { en, fr };
}
