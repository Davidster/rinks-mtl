/**
 * Turns the city's data into text and HTML for the page.
 */

import { simplifyForSearch, type Rink } from "./rinkFilters.js";
import type { ClientTranslations } from "./translations.js";

// The city's times are Montreal times, so "today" means today in Montreal
const MONTREAL_TIME_ZONE = "America/Toronto";

const montrealDay = new Intl.DateTimeFormat("en-CA", { timeZone: MONTREAL_TIME_ZONE });

/**
 * Escapes text from the city's data for use in HTML.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Escapes a text for HTML and highlights every occurrence of the search term in it. This doesn't use
 * Fuse.js's match positions, which include stray letters around the actual match.
 */
export function highlightText(originalText: string, searchTerm: string): string {
  const text = originalText.normalize(); // So that positions are the same in the simplified text
  if (!searchTerm) {
    return escapeHtml(text);
  }
  const lowerText = simplifyForSearch(text);
  const lowerTerm = simplifyForSearch(searchTerm);
  let html = "";
  let end = 0;
  for (
    let start = lowerText.indexOf(lowerTerm);
    start !== -1;
    start = lowerText.indexOf(lowerTerm, end)
  ) {
    html += escapeHtml(text.slice(end, start));
    end = start + lowerTerm.length;
    html += `<span class="highlight">${escapeHtml(text.slice(start, end))}</span>`;
  }
  return html + escapeHtml(text.slice(end));
}

/**
 * Creates the date formats of a language. This is much slower than using them.
 */
function createDateFormats(locale: string) {
  const create = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
    new Intl.DateTimeFormat(locale, { timeZone: MONTREAL_TIME_ZONE, ...options });
  return {
    time: create({ hour: "numeric", minute: "2-digit" }),
    day: create({ month: "short", day: "numeric" }),
    dayAndYear: create({ month: "short", day: "numeric", year: "numeric" }),
    full: create({ dateStyle: "long", timeStyle: "short" }),
  };
}

const dateFormats = new Map<string, ReturnType<typeof createDateFormats>>();

function getDateFormats({ locale }: ClientTranslations): ReturnType<typeof createDateFormats> {
  const formats = dateFormats.get(locale) ?? createDateFormats(locale);
  dateFormats.set(locale, formats);
  return formats;
}

/**
 * Formats when a rink was last updated: "today 10:06 a.m.", "yesterday 4:12 p.m." or "Apr 14",
 * with the year added when it isn't this year. Falls back to the city's own text.
 */
export function formatUpdated(rink: Rink, t: ClientTranslations): string {
  if (!rink.lastUpdated) {
    return rink.lastUpdatedRaw;
  }
  const date = new Date(rink.lastUpdated);
  if (Number.isNaN(date.getTime())) {
    return rink.lastUpdatedRaw;
  }

  const now = new Date();
  const day = montrealDay.format(date);
  const today = montrealDay.format(now);
  const yesterday = montrealDay.format(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const formats = getDateFormats(t);

  if (day === today) {
    return `${t.today} ${formats.time.format(date)}`;
  }
  if (day === yesterday) {
    return `${t.yesterday} ${formats.time.format(date)}`;
  }
  const isSameYear = day.slice(0, 4) === today.slice(0, 4);
  return (isSameYear ? formats.day : formats.dayAndYear).format(date);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Formats when a rink was last updated as a time element showing formatUpdated's short form. A
 * mouse shows the full date and time on hover, and a tap swaps it in (see home.ts).
 */
export function updatedTimeHtml(
  rink: Rink,
  t: ClientTranslations,
  { capitalizeFirst }: { readonly capitalizeFirst: boolean }
): string {
  const short = capitalizeFirst ? capitalize(formatUpdated(rink, t)) : formatUpdated(rink, t);
  const date = rink.lastUpdated ? new Date(rink.lastUpdated) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return escapeHtml(short);
  }
  const full = getDateFormats(t).full.format(date);
  return `<time class="updated-time" datetime="${date.toISOString()}" title="${escapeHtml(full)}" data-short="${escapeHtml(short)}" data-full="${escapeHtml(full)}">${escapeHtml(short)}</time>`;
}
