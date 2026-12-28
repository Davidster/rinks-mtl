import { parse, type HTMLElement } from "node-html-parser";
import type { Rink } from "../types/rink.js";
import { fetchCityPage } from "./cityPage.js";
import { fromMontrealTime } from "./montrealTime.js";

const MONTREAL_RINKS_URL_EN = "https://montreal.ca/en/outdoor-skating-rinks-conditions";
const MONTREAL_RINKS_URL_FR = "https://montreal.ca/conditions-des-patinoires-exterieures";

const PAGE_TIME_LIMIT_MS = 20 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** The city's site didn't answer, or answered with an error */
export class CityUnreachableError extends Error {}

/**
 * Month name to number mapping (English).
 */
const MONTH_NAMES_EN: ReadonlyMap<string, number> = new Map([
  ["january", 0],
  ["february", 1],
  ["march", 2],
  ["april", 3],
  ["may", 4],
  ["june", 5],
  ["july", 6],
  ["august", 7],
  ["september", 8],
  ["october", 9],
  ["november", 10],
  ["december", 11],
]);

/**
 * Month name to number mapping (French).
 */
const MONTH_NAMES_FR: ReadonlyMap<string, number> = new Map([
  ["janvier", 0],
  ["février", 1],
  ["mars", 2],
  ["avril", 3],
  ["mai", 4],
  ["juin", 5],
  ["juillet", 6],
  ["août", 7],
  ["septembre", 8],
  ["octobre", 9],
  ["novembre", 10],
  ["décembre", 11],
]);

/**
 * Parses the last updated timestamp string into a Date object.
 * Handles formats like "January 4 - 10:10 am" (English) or "4 janvier à 13 h 05" (French)
 * Year logic: use the current year, unless that would put the date in the future.
 * Times are interpreted as Montreal time (America/Montreal, Eastern Time).
 */
function parseLastUpdated(timestampText: string, isFrench: boolean): Date | null {
  const trimmed = timestampText.trim();
  if (!trimmed) {
    return null; // Return null if empty
  }

  let monthNum: number;
  let day: number;
  let hour: number;
  let minute: number;

  if (isFrench) {
    // French format: "4 janvier à 13 h 05" or "30 décembre à 6 h 03". The 1st may be written "1er".
    const match = trimmed.match(/^(\d+)(?:er)?\s+([a-zéèêàùûôîç]+)\s+à\s+(\d+)\s+h\s+(\d+)$/i);
    if (!match) {
      return null; // Fallback if parsing fails
    }

    const [, dayStr, monthName, hourStr, minuteStr] = match;
    const foundMonthNum = MONTH_NAMES_FR.get(monthName.toLowerCase());
    if (foundMonthNum === undefined) {
      return null; // Fallback if month not recognized
    }

    day = Number.parseInt(dayStr, 10);
    hour = Number.parseInt(hourStr, 10);
    minute = Number.parseInt(minuteStr, 10);
    monthNum = foundMonthNum;
  } else {
    // English format: "January 4 - 10:10 am" or "December 31 - 12:06 pm"
    const match = trimmed.match(/^(\w+)\s+(\d+)\s*-\s*(\d+):(\d+)\s*(am|pm)$/i);
    if (!match) {
      return null; // Fallback if parsing fails
    }

    const [, monthName, dayStr, hourStr, minuteStr, amPm] = match;
    const foundMonthNum = MONTH_NAMES_EN.get(monthName.toLowerCase());
    if (foundMonthNum === undefined) {
      return null; // Fallback if month not recognized
    }

    day = Number.parseInt(dayStr, 10);
    hour = Number.parseInt(hourStr, 10);
    minute = Number.parseInt(minuteStr, 10);
    monthNum = foundMonthNum;

    // Convert to 24-hour format
    if (amPm.toLowerCase() === "pm" && hour !== 12) {
      hour += 12;
    } else if (amPm.toLowerCase() === "am" && hour === 12) {
      hour = 0;
    }
  }

  // The page shows Montreal clock time: standard time, or daylight saving time from March
  const buildDate = (year: number): Date => fromMontrealTime(year, monthNum, day, hour, minute);

  // The page omits the year. An update can't be in the future, so if the current year gives a
  // future date it must be from last year. The one-day margin allows for clock/timezone differences.
  const now = new Date();
  const date = buildDate(now.getFullYear());
  return date.getTime() > now.getTime() + ONE_DAY_MS ? buildDate(now.getFullYear() - 1) : date;
}

/**
 * Determines if a rink is open based on the badge text.
 */
function determineIsOpen(badgeText: string, isFrench: boolean): boolean {
  const lowerBadge = badgeText.toLowerCase();

  if (isFrench) {
    // French badge text: "Fermé" or "Ouvert"
    return lowerBadge === "ouvert";
  } else {
    // English badge text: "Closed" or "Open"
    return lowerBadge === "open";
  }
}

/**
 * Gets the text of every element that matches, joined together. It is empty if none do.
 */
function getText(parent: HTMLElement | undefined, selector: string): string {
  const elements = parent?.querySelectorAll(selector) ?? [];
  return elements
    .map((element) => element.textContent)
    .join("")
    .trim();
}

/** What the city says about a rink, the same way in its listing and on the park's page */
interface RinkState {
  readonly type: string;
  /** Like "Déblayée et resurfacée". Empty in the listing, which only says open or closed. */
  readonly condition: string;
  readonly badgeText: string;
  readonly lastUpdatedRaw: string;
}

/**
 * Reads the state of a rink from the element that has its type and state.
 */
function parseRinkState(element: HTMLElement, isFrench: boolean): RinkState {
  const content = element.querySelector(".list-item-content");
  // The condition is in the only div without a class, between the "Facility status" label and the date
  const condition = element.querySelector(
    ".list-item-content > div:not(.list-item-label):not(.mt-1)"
  );
  // Match pattern like "Last updated November 7 - 5:19 pm" or "Mis à jour le 4 janvier à 13 h 05"
  const lastUpdatedPattern = isFrench
    ? /Mis à jour le\s+(\d+(?:er)?\s+[a-zéèêàùûôîç]+\s+à\s+\d+\s+h\s+\d+)/i
    : /Last updated\s+(\w+\s+\d+\s*-\s*\d+:\d+\s*(?:am|pm))/i;
  return {
    type: getText(element, "strong.h4.mb-2"),
    condition: condition?.textContent.trim() ?? "",
    badgeText: content ? getText(content, ".badge") : "",
    lastUpdatedRaw: content?.textContent.match(lastUpdatedPattern)?.[1]?.trim() ?? "",
  };
}

/** The condition of a rink's ice, from the city's page about its park */
export interface IceCondition {
  /** The city's exact words. Empty if it doesn't say. */
  readonly condition: string;
  // Which rink it is about, and when
  readonly type: string;
  readonly lastUpdatedRaw: string;
  readonly isOpen: boolean;
}

/**
 * Reads the ice's condition at every rink on the city's page about a park. It can also have other
 * things, like ski trails.
 */
export function parseIceConditions(html: string, isFrench: boolean): readonly IceCondition[] {
  return parse(html)
    .querySelectorAll("#section-installations .encart")
    .map((element) => parseRinkState(element, isFrench))
    .map(({ type, condition, badgeText, lastUpdatedRaw }) => ({
      ...{ type, condition, lastUpdatedRaw },
      isOpen: determineIsOpen(badgeText, isFrench),
    }));
}

/**
 * Parses a single Montreal rinks page (English or French).
 */
function parseRinksPage(html: string, isFrench: boolean, baseUrl: string): Rink[] {
  const rinks: Rink[] = [];

  // Each rink is in a li.list-element
  const elements = parse(html).querySelectorAll("li.list-element");
  elements.forEach((element) => {
    const { type, condition, badgeText, lastUpdatedRaw } = parseRinkState(element, isFrench);
    if (!type) {
      console.warn("Failed to parse rink: No type found");
      return;
    }
    const iceStatus = condition || badgeText;
    const infoItems = element.querySelectorAll(".list-group-info-item");

    // Name and hyperlink: Second .list-group-info-item > .list-item-action > a
    const secondInfoItem = infoItems.at(-1);
    const name =
      getText(secondInfoItem, ".list-item-action a .link-icon-label") ||
      getText(secondInfoItem, ".list-item-action a");
    const href = secondInfoItem?.querySelector(".list-item-action a")?.getAttribute("href") ?? "";
    const hyperlink = href.startsWith("http") ? href : `https://montreal.ca${href}`;

    // Address: Second .list-group-info-item > .list-item > div (after the link)
    const addressDiv = secondInfoItem?.querySelectorAll(".list-item > div").at(-1);
    const address = addressDiv?.textContent.trim();

    // Only add if we have the minimum required fields
    if (type && iceStatus && lastUpdatedRaw) {
      rinks.push({
        type,
        iceStatus,
        lastUpdatedRaw,
        lastUpdated: parseLastUpdated(lastUpdatedRaw, isFrench),
        isOpen: determineIsOpen(badgeText, isFrench),
        name: name || "Unknown",
        hyperlink: hyperlink || baseUrl,
        address: address || "Unknown",
        city: "Montréal",
        source: "montreal",
      });
    } else {
      // The city lists some rinks as "Not available", without a date
      const missing = iceStatus ? "date" : "status";
      console.warn(`[FETCH] Skipped ${name || hyperlink}: no ${missing} (${badgeText || type})`);
    }
  });

  return rinks;
}

/**
 * Fetches the HTML of a single page of results (1-based).
 */
async function fetchRinksPage(baseUrl: string, page: number): Promise<string> {
  const url = `${baseUrl}?page=${page}`;
  try {
    return await fetchCityPage(url, AbortSignal.timeout(PAGE_TIME_LIMIT_MS));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CityUnreachableError(`Failed to fetch ${url}: ${reason}`, { cause: error });
  }
}

/**
 * Determines the number of result pages from the first page's heading:
 * "1 to 20 of 227 results" (English) or "1 à 20 sur 227 résultats" (French). It is 0 if the page
 * says that there are no results. Throws if the page says neither, so a site change doesn't silently
 * truncate the results.
 */
function parsePageCount(firstPageHtml: string, baseUrl: string): number {
  const page = parse(firstPageHtml);
  const match = getText(page, "h2").match(/1 (?:to|à) (\d+) (?:of|sur) (\d+) (?:result|résultat)/i);
  if (!match) {
    if (/no results|aucun résultat/i.test(getText(page, ".empty-state"))) {
      return 0;
    }
    throw new Error(`Could not find the total number of results on ${baseUrl}`);
  }

  const pageSize = Number.parseInt(match[1], 10);
  const total = Number.parseInt(match[2], 10);
  return Math.ceil(total / pageSize);
}

/**
 * Fetches and parses every page of the rinks listing in one language.
 */
async function fetchAllRinks(baseUrl: string, isFrench: boolean): Promise<Rink[]> {
  const firstPage = await fetchRinksPage(baseUrl, 1);
  const pageCount = parsePageCount(firstPage, baseUrl);
  if (pageCount === 0) {
    return [];
  }
  const otherPages = await Promise.all(
    Array.from({ length: pageCount - 1 }, (_, index) => fetchRinksPage(baseUrl, index + 2))
  );
  const rinks = [firstPage, ...otherPages].flatMap((html) =>
    parseRinksPage(html, isFrench, baseUrl)
  );
  if (rinks.length === 0) {
    // Not the same as having no results: the site must have changed how it shows them
    throw new Error(`Could not read any of the results on ${baseUrl}`);
  }
  return rinks;
}

/**
 * Fetches and parses the Montreal skating rinks pages (both English and French). Throws a
 * CityUnreachableError if they can't be fetched, or another error if they can't be understood.
 * @returns Object with separate arrays for English and French rinks
 */
export async function parseMontrealRinks(): Promise<{
  readonly rinksEn: readonly Rink[];
  readonly rinksFr: readonly Rink[];
}> {
  console.info(`[FETCH] Re-fetching Montreal rinks site (EN): ${MONTREAL_RINKS_URL_EN}`);
  console.info(`[FETCH] Re-fetching Montreal rinks site (FR): ${MONTREAL_RINKS_URL_FR}`);

  const [rinksEn, rinksFr] = await Promise.all([
    fetchAllRinks(MONTREAL_RINKS_URL_EN, false),
    fetchAllRinks(MONTREAL_RINKS_URL_FR, true),
  ]);

  console.info(
    `[FETCH] Successfully parsed ${rinksEn.length} English rinks and ${rinksFr.length} French rinks from Montreal site`
  );
  return {
    rinksEn,
    rinksFr,
  };
}
