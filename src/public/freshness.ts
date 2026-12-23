/**
 * Says how fresh the rinks are: always in the about sheet, and with a warning above the list when
 * they are old or missing.
 */

import type { Freshness } from "./liveRinks.js";
import { escapeHtml } from "./rinkText.js";
import type { ClientTranslations } from "./translations.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How old the rinks can be without a warning */
const MAX_AGE_MS = 2 * HOUR_MS;

const WARNING_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5L2.5 20h19z" /><path d="M12 10v4.5" /><path d="M12 17.3h.01" /></svg>`;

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
 * Gets the warning to show, or null if the rinks are fresh. Only blames the city's site when we know
 * that it is the reason.
 */
export function getWarning(
  { ageMs, isCityDown }: Freshness,
  t: ClientTranslations
): Warning | null {
  if (ageMs !== null && ageMs < MAX_AGE_MS) {
    return null;
  }
  const outcome =
    ageMs === null ? t.rinksWillAppear : t.lastRefreshed.replace("{ago}", formatAgo(ageMs, t));
  return {
    title: ageMs === null ? t.cantLoadRinks : t.mayBeOutdated,
    details: isCityDown ? `${t.cantReachCity} ${outcome}` : outcome,
  };
}

/**
 * Shows how fresh the rinks are everywhere on the page.
 */
export function showFreshness(freshness: Freshness, t: ClientTranslations): void {
  const { ageMs } = freshness;
  const line = document.getElementById("data-freshness");
  if (line) {
    line.textContent = ageMs === null ? "" : t.dataRefreshed.replace("{ago}", formatAgo(ageMs, t));
  }

  const warning = getWarning(freshness, t);
  const html = warning
    ? `<div class="data-warning">${WARNING_ICON}<p><strong>${escapeHtml(warning.title)}</strong> ${escapeHtml(warning.details)}</p></div>`
    : "";
  document.body.classList.toggle("no-rinks", ageMs === null);
  document.querySelectorAll<HTMLElement>(".data-warnings").forEach((element) => {
    // Screen readers read it out again whenever it is replaced
    if (element.dataset.html !== html) {
      element.dataset.html = html;
      element.innerHTML = html;
    }
  });
}
