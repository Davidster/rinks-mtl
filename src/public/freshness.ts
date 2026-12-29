/**
 * Says how fresh the rinks are: always in the about sheet, and with a warning above the list when
 * they are old or missing.
 */

import type { Freshness } from "./liveRinks.js";
import { escapeHtml, warningIconHtml } from "./rinkText.js";
import type { ClientTranslations } from "./translations.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How old the rinks can be without a warning */
const MAX_AGE_MS = 2 * HOUR_MS;

/**
 * Formats how long ago something was, like "4 minutes ago".
 */
export function formatAgo(ageMs: number, t: ClientTranslations): string {
  if (ageMs < MINUTE_MS) {
    return t.justNow;
  }
  const format = new Intl.RelativeTimeFormat(t.locale);
  if (ageMs < HOUR_MS) {
    return format.format(-Math.floor(ageMs / MINUTE_MS), "minute");
  }
  return ageMs < DAY_MS
    ? format.format(-Math.floor(ageMs / HOUR_MS), "hour")
    : format.format(-Math.floor(ageMs / DAY_MS), "day");
}

export interface Warning {
  readonly title: string;
  readonly details: string;
}

/**
 * Gets the warnings to show: one about all the rinks if they are all old or missing, and otherwise one
 * for each source with old rinks on screen. Only blames a city's site when we know that it is the
 * reason.
 * @param sourcesOnScreen - The sources that have a rink on the part of the map that shows
 */
export function getWarnings(
  { ageMs, isCityDown, sources }: Freshness,
  t: ClientTranslations,
  sourcesOnScreen: ReadonlySet<string>
): readonly Warning[] {
  const blame = (isDown: boolean, outcome: string): string =>
    isDown ? `${t.cantReachCity} ${outcome}` : outcome;
  const lastRefreshed = (age: number): string =>
    t.lastRefreshed.replace("{ago}", formatAgo(age, t));

  if (ageMs === null) {
    return [{ title: t.cantLoadRinks, details: blame(isCityDown, t.rinksWillAppear) }];
  }
  if (ageMs >= MAX_AGE_MS) {
    return [{ title: t.mayBeOutdated, details: blame(isCityDown, lastRefreshed(ageMs)) }];
  }
  return sources
    .filter((source) => source.ageMs >= MAX_AGE_MS && sourcesOnScreen.has(source.source))
    .map((source) => ({
      title: t.sourceMayBeOutdated.replace("{name}", source.name),
      details: blame(source.isCityDown, lastRefreshed(source.ageMs)),
    }));
}

/**
 * Shows how fresh the rinks are everywhere on the page.
 * @param sourcesOnScreen - See getWarnings
 */
export function showFreshness(
  freshness: Freshness,
  t: ClientTranslations,
  sourcesOnScreen: ReadonlySet<string>
): void {
  const { ageMs } = freshness;
  const line = document.getElementById("data-freshness");
  if (line) {
    line.textContent = ageMs === null ? "" : t.dataRefreshed.replace("{ago}", formatAgo(ageMs, t));
  }

  const html = getWarnings(freshness, t, sourcesOnScreen)
    .map(
      ({ title, details }) =>
        `<div class="data-warning">${warningIconHtml(20)}<p><strong>${escapeHtml(title)}</strong> ${escapeHtml(details)}</p></div>`
    )
    .join("");
  document.body.classList.toggle("no-rinks", ageMs === null);
  document.querySelectorAll<HTMLElement>(".data-warnings").forEach((element) => {
    // Screen readers read it out again whenever it is replaced
    if (element.dataset.html !== html) {
      element.dataset.html = html;
      element.innerHTML = html;
    }
  });
}
