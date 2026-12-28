/** Tells the city who reads its site, and where to find us. */
const USER_AGENT = "Patinou (+https://patinou.ca)";

/**
 * Fetches the HTML of a page on the city's site. Every request to it goes through here. Throws if it
 * can't be reached, or answers with an error.
 */
export async function fetchCityPage(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal, headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }
  return await response.text();
}
