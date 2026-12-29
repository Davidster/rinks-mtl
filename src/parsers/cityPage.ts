/** What every source needs to read its city's site. */

/** Tells the cities who reads their sites, and where to find us. */
const USER_AGENT = "Patinou (+https://patinou.ca)";

const RINKS_TIME_LIMIT_MS = 20 * 1000;

/**
 * Gets the text of a part of a page on one line.
 */
export function cleanText(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Logs something that someone has to look at, like a status that we don't know. Railway calls every
 * warning an error, so the tag is what makes these easy to find. They come back with every refresh.
 */
export function logToCheck(message: string): void {
  console.error(`[CHECK] ${message}`);
}

/** The city's site didn't answer, or answered with an error */
export class CityUnreachableError extends Error {}

/**
 * Fetches the HTML of a page on a city's site. Every request to them goes through here. Throws if it
 * can't be reached, or answers with an error.
 */
export async function fetchCityPage(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal, headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }
  return await response.text();
}

/**
 * Fetches the HTML of a page that lists a city's rinks. Throws a CityUnreachableError if that fails.
 */
export async function fetchRinksPage(url: string): Promise<string> {
  try {
    return await fetchCityPage(url, AbortSignal.timeout(RINKS_TIME_LIMIT_MS));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CityUnreachableError(`Failed to fetch ${url}: ${reason}`, { cause: error });
  }
}
