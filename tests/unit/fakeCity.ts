/**
 * A fake version of the cities' websites, for code that uses fetch.
 */

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, type TestContext } from "node:test";
import { robots } from "../../src/parsers/cityPage.js";

type Language = "en" | "fr";

const PAGE_SIZE = 20;

export { SAVED_ON } from "../data/savedOn.js";

/** Gets the city's saved listing: one rink's HTML per item */
export function getSavedListing(lang: Language): readonly string[] {
  const file = new URL(`../data/city-${lang}.html`, import.meta.url);
  return readFileSync(file, "utf8").trim().split(/\r?\n/);
}

/** Makes a rink's HTML like the city's */
export function rinkHtml({
  type = "Patinoire avec bandes",
  updated = "Mis à jour le<!-- --> <!-- -->5&nbsp;mars à 11&nbsp;h&nbsp;30",
  badge = "Fermé",
  name = "Parc Test",
  href = "/lieux/parc-test",
  address = "1, rue Test",
}: {
  readonly type?: string;
  readonly updated?: string;
  readonly badge?: string;
  readonly name?: string;
  readonly href?: string;
  readonly address?: string;
} = {}): string {
  return `<li class="list-element col-12"><div class="encart border mb-4"><strong class="h4 mb-2">${type}</strong><div class="encart-body d-flex h-100 flex-column"><div class="list"><div class="list-group-info-item"><div class="list-item " data-reactroot=""><div class="list-item-content"><div class="list-item-label">État de l'installation</div>${updated}<div class="mt-1"><span class="badge badge-danger  ">${badge}</span></div></div></div></div><div class="list-group-info-item"><div class="list-item " data-reactroot=""><div class="list-item-action"><a href="${href}" class="link-has-icon"><div><div class="link-icon-label">${name}</div></div></a></div><div>${address}</div></div></div></div></div></div></li>`;
}

/** Makes one page of a listing like the city's, which has no heading if there are no results */
export function listingPage(lang: Language, items: readonly string[], page: number): string {
  if (items.length === 0) {
    const message =
      lang === "fr"
        ? "Votre recherche ne donne aucun résultat. Essayez d'autres mots ou désactivez les filtres."
        : "There were no results for your search. Please try other words or remove the filters.";
    return `<!DOCTYPE html><html><body><div class="empty-state pt-4 mb-8 d-block text-center" id="empty-state"><p>${message}</p></div><h2>Menu</h2></body></html>`;
  }
  const start = (page - 1) * PAGE_SIZE;
  const shown = items.slice(start, start + PAGE_SIZE);
  const range = [start + 1, start + shown.length, items.length] as const;
  const heading =
    lang === "fr"
      ? `${range[0]} à ${range[1]} sur ${range[2]} résultats`
      : `${range[0]} to ${range[1]} of ${range[2]} results`;
  return `<!DOCTYPE html><html><body><h2 class="h5 mb-0">${heading}</h2><ul class="row cards mb-0">${shown.join("")}</ul><h2>Menu</h2></body></html>`;
}

/** Makes a rink's HTML like on the city's page about its park */
export function parkRinkHtml({
  type = "Patinoire avec bandes",
  condition = "Déblayée et resurfacée",
  updated = "Mis à jour le 5&nbsp;mars à 11&nbsp;h&nbsp;30",
  badge = "Ouvert",
}: {
  readonly type?: string;
  /** Null if the city doesn't say */
  readonly condition?: string | null;
  readonly updated?: string;
  readonly badge?: string;
} = {}): string {
  return `<li class="col-12 col-sm-6 col-lg-4 mb-4 d-flex"><div class="encart border"><strong class="h4 mb-2">${type}</strong><div class="encart-body d-flex h-100 flex-column"><div class="list-item "><div class="list-item-content"><div class="list-item-label">État de l'installation</div>${condition === null ? "" : `<div>${condition}</div>`}${updated}<div class="mt-1"><span class="badge badge-success  ">${badge}</span></div></div></div></div></div></li>`;
}

/** Makes a page about a park like the city's */
export function parkPage(items: readonly string[]): string {
  return `<!DOCTYPE html><html><body><section class="pt-8 border-top mb-4" id="section-installations" tabindex="-1"><h2>Installations</h2><ul class="row list-unstyled mb-0"><li class="col-12"><h3 class="mb-1">Patinoires extérieures</h3><ul class="row list-unstyled">${items.join("")}</ul></li></ul></section></body></html>`;
}

const POINTE_CLAIRE_TABLES = { en: "/en/_dynamic_include_118", fr: "/_dynamic_include_480" };

/** Gets the table of rinks that Pointe-Claire's page loads, saved on December 29, 2026 */
export function getPointeClaireTable(lang: Language): string {
  return readFileSync(new URL(`../data/pointe-claire-${lang}.html`, import.meta.url), "utf8");
}

/**
 * Answers a request to Pointe-Claire's site: its page about rinks, or the table that it loads.
 * @param tables - Null for a page that loads no table
 */
export function answerPointeClaire(
  { pathname }: URL,
  tables: { readonly en: string; readonly fr: string } | null
): Response {
  const lang = pathname.startsWith("/en/") ? "en" : "fr";
  if (tables && pathname === POINTE_CLAIRE_TABLES[lang]) {
    return new Response(tables[lang]);
  }
  if (!/\/(outdoor-rinks|patinoires-exterieures)$/.test(pathname)) {
    return new Response("", { status: 404 });
  }
  const load = (path: string) =>
    `<span id="blitz-inject-3" class="blitz-inject" data-blitz-id="3" data-blitz-uri="${path}" data-blitz-params="" data-blitz-property=""></span>`;
  return new Response(
    `<!DOCTYPE html><html><body><header>${load("/_dynamic_include_1")}</header><main><section class="section-container"><div class="container">${tables ? load(POINTE_CLAIRE_TABLES[lang]) : ""}</div></section></main></body></html>`
  );
}

/**
 * Gets the table of rinks on Côte-Saint-Luc's page, and the lists under it, saved on December 29, 2026.
 * The English one was an old copy that the site had kept, from December 25.
 */
export function getCoteSaintLucTable(lang: Language): string {
  return readFileSync(new URL(`../data/cote-saint-luc-${lang}.html`, import.meta.url), "utf8");
}

/** Gets the parts of Dorval's page about its rinks and snow hills, saved on December 30, 2026 */
export function getDorvalPage(lang: Language): string {
  return readFileSync(new URL(`../data/dorval-${lang}.html`, import.meta.url), "utf8");
}

/** Gets the tables of rinks and toboggan hills on Candiac's page, saved on December 30, 2026 */
export function getCandiacPage(): string {
  return readFileSync(new URL("../data/candiac.html", import.meta.url), "utf8");
}

/** Gets Carignan's list of rinks, saved on January 2, 2027 */
export function getCarignanList(): string {
  return readFileSync(new URL("../data/carignan.json", import.meta.url), "utf8");
}

/** Gets a site's robots.txt, saved on January 1 or 2, 2027 */
export function getRobotsTxt(hostname: string): string {
  return readFileSync(new URL(`../data/robots/${hostname}.txt`, import.meta.url), "utf8");
}

/** The sites that the code can use */
const CITY_SITES = [
  "montreal.ca",
  "www.pointe-claire.ca",
  "cotesaintluc.org",
  "www.ville.dorval.qc.ca",
  "candiac.ca",
  "www.carignan.quebec",
];

/**
 * Replaces fetch until the test ends. Requests to Montreal get pages of these listings, those to the
 * other cities get their saved pages, and any other request fails.
 * @param parkPages - Montreal's pages about parks, by their address. The others don't exist.
 * @returns The addresses requested so far
 */
export function fakeCity(
  t: TestContext,
  listings: { readonly en: readonly string[]; readonly fr: readonly string[] },
  parkPages: Readonly<Record<string, string | Promise<string>>> = {}
): readonly string[] {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    requests.push(input);
    const url = new URL(input);
    if (!CITY_SITES.includes(url.hostname)) {
      throw new TypeError(`Unexpected request to ${url.hostname}`);
    }
    if (!new Headers(init?.headers).get("User-Agent")?.includes("https://patinou.ca")) {
      throw new TypeError("The city can't tell who we are");
    }
    if (url.pathname === "/robots.txt") {
      return new Response(getRobotsTxt(url.hostname));
    }
    if (url.hostname === "www.pointe-claire.ca") {
      const tables = { en: getPointeClaireTable("en"), fr: getPointeClaireTable("fr") };
      return answerPointeClaire(url, tables);
    }
    if (url.hostname === "cotesaintluc.org") {
      return new Response(getCoteSaintLucTable(url.pathname.startsWith("/en/") ? "en" : "fr"));
    }
    if (url.hostname === "www.ville.dorval.qc.ca") {
      return new Response(getDorvalPage(url.pathname.startsWith("/en/") ? "en" : "fr"));
    }
    if (url.hostname === "candiac.ca") {
      return new Response(getCandiacPage());
    }
    if (url.hostname === "www.carignan.quebec") {
      return new Response(getCarignanList());
    }
    if (/^\/(en\/places|lieux)\//.test(url.pathname)) {
      const page = await parkPages[input];
      return new Response(page ?? "", { status: page === undefined ? 404 : 200 });
    }
    const lang = url.pathname.startsWith("/en/") ? "en" : "fr";
    const page = Number(url.searchParams.get("page"));
    return new Response(listingPage(lang, listings[lang], page));
  });
  return requests;
}

/** Sets the clock until the test ends. Only the date: timers still work normally. */
export function setNow(t: TestContext, now: string | Date): void {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(now) });
}

/** Hides what the site's code logs, for a whole test file */
export function hideLogs(): void {
  for (const level of ["info", "warn", "error"] as const) {
    mock.method(console, level, () => undefined);
  }
}

/** Lets the site's code read any page without asking for robots.txt first, for a whole test file */
export function ignoreRobotsTxt(): void {
  mock.method(robots, "check", () => Promise.resolve());
}

/** Gets the logs that someone has to look at, until the test ends */
export function getLogsToCheck(t: TestContext): readonly string[] {
  const logs: string[] = [];
  t.mock.method(console, "error", (line: string) => {
    if (line.startsWith("[CHECK]")) {
      logs.push(line);
    }
  });
  return logs;
}

let cacheFolder: string | undefined;

/** Moves to a temporary folder whose file has these positions, since the code writes to it */
export function useParkPositions(positions: object): void {
  cacheFolder ??= mkdtempSync(join(tmpdir(), "rinks-mtl-test-"));
  process.chdir(cacheFolder);
  writeFileSync("park_positions.json", JSON.stringify(positions));
}

/** Reads the positions in the current folder */
export function readParkPositions(): unknown {
  return JSON.parse(readFileSync("park_positions.json", "utf8"));
}
