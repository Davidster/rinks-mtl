/** Tells the cities who reads their sites, and where to find us. */
const USER_AGENT = "Patinou (+https://patinou.ca)";

const RINKS_TIME_LIMIT_MS = 20 * 1000;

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
