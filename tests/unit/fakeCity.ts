/**
 * A fake version of the city's website, and of Google's address lookups, for code that uses fetch.
 */

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, type TestContext } from "node:test";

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

/**
 * Replaces fetch until the test ends. Requests to the city get pages of these listings, and any
 * other request fails.
 * @returns The addresses requested so far
 */
export function fakeCity(
  t: TestContext,
  listings: { readonly en: readonly string[]; readonly fr: readonly string[] }
): readonly string[] {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", (input: string) => {
    requests.push(input);
    const url = new URL(input);
    if (url.hostname !== "montreal.ca") {
      return Promise.reject(new TypeError(`Unexpected request to ${url.hostname}`));
    }
    const lang = url.pathname.startsWith("/en/") ? "en" : "fr";
    const page = Number(url.searchParams.get("page"));
    return Promise.resolve(new Response(listingPage(lang, listings[lang], page)));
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

let cacheFolder: string | undefined;

/** Moves to a temporary folder whose geocoding cache has these places, since the code writes to it */
export function useGeocodingCache(cache: object): void {
  cacheFolder ??= mkdtempSync(join(tmpdir(), "rinks-mtl-test-"));
  process.chdir(cacheFolder);
  writeFileSync("rinks_geocoding.json", JSON.stringify(cache));
}

/** Reads the geocoding cache in the current folder */
export function readGeocodingCache(): unknown {
  return JSON.parse(readFileSync("rinks_geocoding.json", "utf8"));
}
