/** What every source needs to read its city's site. */

import { BOT_SITE, getSignatureHeaders } from "./botSignature.js";
import { parseRobotsTxt, type RobotsTxt } from "./robotsTxt.js";

/** What robots.txt files can call us */
export const BOT_NAME = "Patinou";

/** Tells the cities who reads their sites. The link opens pages/botPage.ts. */
export const USER_AGENT = `${BOT_NAME} (+${BOT_SITE}/bot)`;

const RINKS_TIME_LIMIT_MS = 20 * 1000;
const ROBOTS_TIME_LIMIT_MS = 10 * 1000;

// How long we use what we read in a robots.txt file, which is the most that its standard recommends
const ROBOTS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// Enough for a whole robots.txt, unless a site sends something huge instead
const MAX_LOGGED_LENGTH = 10_000;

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

/** The city's robots.txt doesn't let us read a page */
export class NotAllowedError extends Error {}

/** What we read in the last day, by the site's address */
const robotsTxts = new Map<
  string,
  { readonly file: Promise<ReadRobotsTxt>; readonly readAt: number }
>();

interface ReadRobotsTxt extends RobotsTxt {
  /** What the site answered, for the logs */
  readonly answer: string;
}

/**
 * Describes what a site answered on one line. Sites can answer our server differently than they answer
 * others, so without this we couldn't know what it got.
 */
function describeAnswer({ url, headers }: Response, text: string): string {
  const from = ["server", "last-modified"].map((name) => `${name}: ${headers.get(name) ?? "none"}`);
  return `from ${url || "the same address"}, ${from.join(", ")}, ${JSON.stringify(text.slice(0, MAX_LOGGED_LENGTH))}`;
}

/**
 * Requests something from a city's site, and says who we are.
 */
function request(url: string, signal: AbortSignal): Promise<Response> {
  return fetch(url, {
    signal,
    headers: { "User-Agent": USER_AGENT, ...getSignatureHeaders(url) },
  });
}

/**
 * Reads a site's robots.txt. Throws if that fails, since we can't know what it allows.
 */
async function readRobotsTxt(origin: string): Promise<ReadRobotsTxt> {
  const url = `${origin}/robots.txt`;
  const response = await request(url, AbortSignal.timeout(ROBOTS_TIME_LIMIT_MS));
  if (response.status === 404 || response.status === 410) {
    return { ...parseRobotsTxt("", BOT_NAME), answer: "" }; // Without the file, everything is allowed
  }
  if (!response.ok) {
    throw new Error(`Could not read ${url}: ${response.status} ${response.statusText}`);
  }
  const text = await response.text();
  const answer = describeAnswer(response, text);
  if (text.trimStart().startsWith("<")) {
    throw new Error(`Could not read ${url}: it is a web page, ${answer}`); // Like one that checks for bots
  }
  const robotsTxt = parseRobotsTxt(text, BOT_NAME);
  if (robotsTxt.crawlDelay !== null) {
    logToCheck(`${url} has a Crawl-delay, which we don't follow yet: ${robotsTxt.crawlDelay}`);
  }
  return { ...robotsTxt, answer };
}

/** In an object so that tests about something else can replace it */
export const robots = {
  /**
   * Makes sure that a city's robots.txt lets us read a page. Throws a NotAllowedError if it doesn't, or
   * another error if the file can't be read. It is then tried again the next time.
   */
  async check(url: string): Promise<void> {
    const { origin } = new URL(url);
    let known = robotsTxts.get(origin);
    if (!known || Date.now() - known.readAt >= ROBOTS_MAX_AGE_MS) {
      known = { file: readRobotsTxt(origin), readAt: Date.now() };
      robotsTxts.set(origin, known);
      known.file.catch(() => robotsTxts.delete(origin));
    }
    const robotsTxt = await known.file;
    if (!robotsTxt.isAllowed(url)) {
      logToCheck(`${origin}/robots.txt doesn't let us read ${url}. It was ${robotsTxt.answer}`);
      throw new NotAllowedError(`${origin}/robots.txt doesn't let us read ${url}`);
    }
  },
};

/**
 * Fetches the HTML of a page on a city's site. Every request to them goes through here. Throws if it
 * can't be reached, answers with an error, or doesn't let bots read the page.
 */
export async function fetchCityPage(url: string, signal: AbortSignal): Promise<string> {
  await robots.check(url);
  const response = await request(url, signal);
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }
  return await response.text();
}

/**
 * Fetches the HTML of a page that lists a city's rinks. Throws a CityUnreachableError if that fails, or a
 * NotAllowedError.
 */
export async function fetchRinksPage(url: string): Promise<string> {
  try {
    return await fetchCityPage(url, AbortSignal.timeout(RINKS_TIME_LIMIT_MS));
  } catch (error) {
    if (error instanceof NotAllowedError) {
      throw error; // The city's site isn't down, so visitors aren't told that it is
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new CityUnreachableError(`Failed to fetch ${url}: ${reason}`, { cause: error });
  }
}
