/**
 * Turns the city's data into text and HTML for the page. The server uses this too, so it can't need
 * the page.
 */

import { getParkPath } from "./parkLinks.js";
import { parkPictureHtml } from "./parkPicture.js";
import {
  getLocationKey,
  getMainRink,
  getParkKey,
  getRinkDistance,
  getShownRink,
  groupRinks,
  createWordFinder,
  simplifyForSearch,
  type FilteredRink,
  type getNearbyPlaces,
  type LastUpdatedFilter,
  type NearbyPlace,
  type Rink,
} from "./rinkFilters.js";
import type { ClientTranslations } from "./translations.js";

// The city's times are Montreal times, so "today" means today in Montreal
const MONTREAL_TIME_ZONE = "America/Toronto";

/**
 * How long ago an open rink can have been updated before its date stands out, since snow and
 * skaters change the ice in a few days. The user's judgment, on 2026-12-28.
 */
const MAX_OPEN_AGE_MS = 3 * 24 * 60 * 60 * 1000;

const montrealDay = new Intl.DateTimeFormat("en-CA", { timeZone: MONTREAL_TIME_ZONE });
const montrealTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: MONTREAL_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * Checks whether only the day of an update is known. Some cities don't say the time, and those updates
 * count as from the start of the day, at midnight, so that they never look more recent than they are.
 */
function hasNoTime(date: Date): boolean {
  return montrealTime.format(date) === "00:00";
}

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
 * Draws a warning sign.
 * @param label - What it tells screen readers, if there are no words next to it that say it
 */
export function warningIconHtml(size: number, label?: string): string {
  const role = label === undefined ? `aria-hidden="true"` : `role="img" aria-label="${label}"`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${role}><path d="M12 3.5L2.5 20h19z" /><path d="M12 10v4.5" /><path d="M12 17.3h.01" /></svg>`;
}

/**
 * Escapes a text for HTML and highlights every occurrence of the search term in it, or if there is
 * none, the words that it has the start of. This doesn't use Fuse.js's match positions, which include
 * stray letters around the actual match, so nothing is highlighted if there is a typo.
 */
export function highlightText(originalText: string, searchTerm: string): string {
  const text = originalText.normalize(); // So that positions are the same in the simplified text
  if (!searchTerm) {
    return escapeHtml(text);
  }
  const lowerText = simplifyForSearch(text);
  const lowerTerm = simplifyForSearch(searchTerm);
  const matches: { readonly start: number; readonly end: number }[] = [];
  for (
    let start = lowerText.indexOf(lowerTerm);
    start !== -1;
    start = lowerText.indexOf(lowerTerm, start + lowerTerm.length)
  ) {
    matches.push({ start, end: start + lowerTerm.length });
  }
  let html = "";
  let position = 0;
  for (const { start, end } of matches.length > 0
    ? matches
    : createWordFinder(lowerTerm)(lowerText)) {
    html += escapeHtml(text.slice(position, start));
    html += `<span class="highlight">${escapeHtml(text.slice(start, end))}</span>`;
    position = end;
  }
  return html + escapeHtml(text.slice(position));
}

/**
 * Gets what the "open" chip shows after its name, like " (3)".
 */
export function openCountText(rinks: readonly Rink[]): string {
  return ` (${rinks.filter((rink) => rink.isOpen).length})`;
}

/**
 * Gets what the maintenance chip shows: the chosen option, or the filter's name if it is off.
 */
export function maintenanceChipText(filter: LastUpdatedFilter, t: ClientTranslations): string {
  return filter === "all" ? t.recentMaintenance : t.maintenanceOptions[filter];
}

/**
 * Gets what the rink type chip shows: how many types are checked, or only the filter's name if none
 * are, which means all types.
 */
export function typeChipText(checkedCount: number, t: ClientTranslations): string {
  const template = isSingular(checkedCount, t) ? t.typesSelectedOne : t.typesSelectedOther;
  return checkedCount === 0
    ? t.rinkType
    : `${t.rinkType} (${template.replace("{n}", String(checkedCount))})`;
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
    longDay: create({ month: "long", day: "numeric" }),
    longDayAndYear: create({ month: "long", day: "numeric", year: "numeric" }),
    full: create({ dateStyle: "long", timeStyle: "short" }),
    fullDay: create({ dateStyle: "long" }),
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
 * with the year added when it isn't this year. Without the time if the city doesn't say it. Falls back
 * to the city's own text.
 * @param hasLongMonth - Whether to write the whole month, like "April 14"
 */
export function formatUpdated(rink: Rink, t: ClientTranslations, hasLongMonth = false): string {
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

  if (day === today || day === yesterday) {
    const dayName = day === today ? t.today : t.yesterday;
    return hasNoTime(date) ? dayName : `${dayName} ${formats.time.format(date)}`;
  }
  const isSameYear = day.slice(0, 4) === today.slice(0, 4);
  if (hasLongMonth) {
    return (isSameYear ? formats.longDay : formats.longDayAndYear).format(date);
  }
  return (isSameYear ? formats.day : formats.dayAndYear).format(date);
}

const distanceFormats = new Map<string, Intl.NumberFormat>();

/**
 * Formats a distance: "0.5 km", or "12 km" from 10 km, where the decimal doesn't matter anymore.
 */
export function formatDistance(km: number, { locale }: ClientTranslations): string {
  const rounded = Math.max(0.1, Math.round(km * 10) / 10);
  const digits = rounded < 10 ? 1 : 0;
  const key = `${locale} ${digits}`;
  const format =
    distanceFormats.get(key) ??
    new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "kilometer",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  distanceFormats.set(key, format);
  return format.format(rounded).replace(/\s/g, "\u00a0"); // Keeps the unit on the same line
}

/**
 * Formats a rink's address with its city, or only the city if the address isn't known.
 */
export function formatAddress({ address, city }: Rink): string {
  return [address, city].filter((text) => text !== "").join(", ");
}

/**
 * Puts texts on one line with a "·" between them. If they don't fit, the next line starts with a text,
 * never with a "·" (see home.ts).
 */
function partsHtml(parts: readonly string[]): string {
  const separator = `<span class="parts-dot" aria-hidden="true"> · </span>`;
  return `<span class="parts">${parts.map((part, index) => `<span>${index > 0 ? separator : ""}${part}</span>`).join("")}</span>`;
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
  {
    capitalizeFirst,
    hasLongMonth = false,
  }: { readonly capitalizeFirst: boolean; readonly hasLongMonth?: boolean }
): string {
  const text = formatUpdated(rink, t, hasLongMonth);
  const short = capitalizeFirst ? capitalize(text) : text;
  const date = rink.lastUpdated ? new Date(rink.lastUpdated) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return escapeHtml(short);
  }
  const formats = getDateFormats(t);
  const full = (hasNoTime(date) ? formats.fullDay : formats.full).format(date);
  return `<time class="updated-time" datetime="${date.toISOString()}" title="${escapeHtml(full)}" data-short="${escapeHtml(short)}" data-full="${escapeHtml(full)}">${escapeHtml(short)}</time>`;
}

const pluralRules = new Map<string, Intl.PluralRules>();

/**
 * Checks whether a number of rinks is singular. In French, zero is too.
 */
export function isSingular(count: number, { locale }: ClientTranslations): boolean {
  const rules = pluralRules.get(locale) ?? new Intl.PluralRules(locale);
  pluralRules.set(locale, rules);
  return rules.select(count) === "one";
}

/**
 * Formats a status like on the map: a green or gray dot and its text.
 */
export function statusHtml(isOpen: boolean, text: string): string {
  return isOpen
    ? `<span class="rink-status open"><span class="status-dot" aria-hidden="true"></span>${text}</span>`
    : `<span class="rink-status"><span class="status-dot closed" aria-hidden="true"></span>${text}</span>`;
}

/**
 * Formats the status of a park's rinks: "Open" or "Closed", or if there are several, how many are
 * open, like "2/2 open". That also tells visitors that there are several. It is green if any is
 * open, like the park's dot on the map.
 */
function parkStatusHtml(rinks: readonly Rink[], t: ClientTranslations): string {
  const openCount = rinks.filter((rink) => rink.isOpen).length;
  if (rinks.length === 1) {
    return statusHtml(openCount > 0, openCount > 0 ? t.statusOpen : t.statusClosed);
  }
  const text = isSingular(openCount, t) ? t.openCountOne : t.openCountOther;
  return statusHtml(openCount > 0, text.replace("{n}", `${openCount}/${rinks.length}`));
}

interface ListOptions {
  /** Including those that don't match the filters, since the cards count all of a park's rinks */
  readonly allRinks: readonly Rink[];
  readonly searchTerm: string;
  /** Where the visitor is, to show how far the parks are. Null if that isn't known. */
  readonly userLocation: google.maps.LatLngLiteral | null;
}

/**
 * Formats a park's card, which is one link (its name, stretched over the card) to the park's page. A
 * park that isn't on the map has none, so it links to the city's page instead.
 * @param rinks - All the rinks there
 * @param shownRink - The one whose name and link the card has
 */
function parkCardHtml(
  rinks: readonly Rink[],
  shownRink: Rink,
  t: ClientTranslations,
  content: { readonly heading: "h3" | "h4"; readonly nameHtml: string; readonly metaHtml: string }
): string {
  const { heading, nameHtml, metaHtml } = content;
  const locationKey = getLocationKey(shownRink);
  const classes = [
    "rink",
    rinks.some((rink) => rink.isOpen) ? "open" : "closed",
    locationKey !== null ? "locatable" : "",
  ].join(" ");
  const name =
    locationKey !== null
      ? `<a href="${getParkPath(rinks, t)}">${nameHtml}</a>`
      : `<a href="${escapeHtml(shownRink.hyperlink)}" target="_blank" rel="noopener noreferrer">${nameHtml}</a>`;
  return `
    <div class="${classes}" data-park-key="${escapeHtml(getParkKey(shownRink))}" data-location-key="${locationKey ?? ""}">
      <div class="rink-head">
        <${heading} class="rink-name">${name}</${heading}>
        ${parkStatusHtml(rinks, t)}
      </div>
      <p class="rink-meta">${metaHtml}</p>
    </div>
  `;
}

/**
 * Formats the list of rinks: one card for every park that has any of them, in the same order. The
 * types are only in the park's details, since there is no short way to say them (see AGENTS.md).
 */
export function rinksListHtml(
  filteredRinks: readonly FilteredRink[],
  t: ClientTranslations,
  { allRinks, searchTerm, userLocation }: ListOptions
): string {
  const shownRinks = new Set(filteredRinks.map(({ rink }) => rink));
  const parks = groupRinks(allRinks, getParkKey);
  return [...new Set(filteredRinks.map(({ rink }) => getParkKey(rink)))]
    .map((parkKey) => {
      const rinks = parks.get(parkKey) ?? [];
      const shownRink = getShownRink(rinks, shownRinks);
      if (!shownRink) {
        return "";
      }
      const distance = userLocation && getRinkDistance(shownRink, userLocation);
      const distanceHtml =
        distance === null
          ? ""
          : `<strong class="rink-distance">${formatDistance(distance, t)}</strong>`;
      const { address, city } = shownRink;
      const addressHtml = [address, city]
        .filter((text) => text !== "")
        .map((text) => highlightText(text, searchTerm))
        .join(", ");
      return parkCardHtml(rinks, shownRink, t, {
        heading: "h3",
        nameHtml: highlightText(shownRink.name, searchTerm),
        metaHtml: partsHtml([addressHtml, cardUpdatedHtml(rinks, t)]) + distanceHtml,
      });
    })
    .join("");
}

/**
 * Gets the most recently updated of the rinks at one place.
 */
function getLatest(rinks: readonly Rink[]): Rink | undefined {
  return [...rinks].sort((a, b) => ((a.lastUpdated ?? "") < (b.lastUpdated ?? "") ? 1 : -1))[0];
}

/**
 * Gets the open rink whose old date should stand out, if none of the open rinks at one place were
 * updated recently. The closed ones don't count: they often stay the same for months.
 */
function getOldOpenRink(rinks: readonly Rink[]): Rink | undefined {
  const latest = getLatest(rinks.filter((rink) => rink.isOpen));
  const age = Date.now() - Date.parse(latest?.lastUpdated ?? "");
  return age > MAX_OPEN_AGE_MS ? latest : undefined; // Not if there is no date
}

/**
 * Formats when a park was last updated for its card, with a warning sign if it is open and that was
 * a while ago. There is no room for the words there: the park's details have them.
 */
function cardUpdatedHtml(rinks: readonly Rink[], t: ClientTranslations): string {
  const oldRink = getOldOpenRink(rinks);
  if (oldRink) {
    const icon = warningIconHtml(13, t.notUpdatedSince.replace("{when}", "").trim());
    return `<span class="old-update">${icon}${updatedTimeHtml(oldRink, t, { capitalizeFirst: true })}</span>`;
  }
  const latest = getLatest(rinks);
  return latest ? updatedTimeHtml(latest, t, { capitalizeFirst: true }) : "";
}

/**
 * Formats when a park was last updated for its details. If it is open and that was a while ago, it
 * says so and stands out.
 */
function parkUpdatedHtml(rinks: readonly Rink[], latest: Rink, t: ClientTranslations): string {
  const oldRink = getOldOpenRink(rinks);
  if (oldRink) {
    const timeHtml = updatedTimeHtml(oldRink, t, { capitalizeFirst: false, hasLongMonth: true });
    return `<p class="park-updated old">${warningIconHtml(16)}<span>${t.notUpdatedSince.replace("{when}", () => timeHtml)}</span></p>`;
  }
  const when = formatUpdated(latest, t);
  const isRecent = when.startsWith(t.today) || when.startsWith(t.yesterday);
  const timeHtml = updatedTimeHtml(latest, t, { capitalizeFirst: false });
  return `<p class="park-updated">${(isRecent ? t.statusUpdated : t.statusUpdatedOn).replace("{when}", () => timeHtml)}</p>`;
}

/**
 * Formats a park near the one whose details are shown, like a card in the list.
 */
function nearbyCardHtml(
  { rinks, shownRink, distance }: NearbyPlace,
  t: ClientTranslations
): string {
  if (!shownRink) {
    return "";
  }
  const distanceText = t.distanceFromHere.replace("{distance}", formatDistance(distance, t));
  return parkCardHtml(rinks, shownRink, t, {
    heading: "h4",
    nameHtml: escapeHtml(shownRink.name),
    metaHtml: partsHtml([distanceText, cardUpdatedHtml(rinks, t)]),
  });
}

/**
 * Formats the button that turns the filters off, for when they hide rinks.
 * @param isEmpty - Whether no other rinks are shown, which it then says
 */
export function hiddenRinksHtml(
  hiddenCount: number,
  t: ClientTranslations,
  { isEmpty }: { readonly isEmpty: boolean }
): string {
  if (hiddenCount === 0) {
    return "";
  }
  const text = isSingular(hiddenCount, t) ? t.showHiddenOne : t.showHiddenOther;
  return `<div class="no-matches">${isEmpty ? `<p>${t.noMatchesWithFilters}</p>` : ""}<button type="button" class="show-hidden-rinks">${text.replace("{n}", String(hiddenCount))}</button></div>`;
}

interface DetailsOptions {
  /** Where the visitor is, to show how far the park is. Null if that isn't known. */
  readonly userLocation: google.maps.LatLngLiteral | null;
  readonly nearby: ReturnType<typeof getNearbyPlaces>;
}

/**
 * Formats one of a park's rinks: its type, the condition of its ice if it is known, and its status.
 */
function rinkRowHtml(rink: Rink, t: ClientTranslations): string {
  const conditionHtml = rink.iceCondition
    ? `<div class="ice-condition">${escapeHtml(rink.iceCondition)}</div>`
    : "";
  return `<li><div>${escapeHtml(rink.type)}${conditionHtml}</div>${parkStatusHtml([rink], t)}</li>`;
}

/**
 * Formats the details of a park: its name, address and city, links to directions and the city's page, the
 * status and ice of each of its rinks, and the rinks near it.
 * @param rinks - The rinks there, which all have the same coordinates
 */
export function parkDetailsHtml(
  rinks: readonly Rink[],
  t: ClientTranslations,
  { userLocation, nearby }: DetailsOptions
): string {
  const mainRink = getMainRink(rinks);
  const latest = getLatest(rinks);
  if (!mainRink || !latest) {
    return "";
  }
  const { name, address, hyperlink, lat, lng } = mainRink;
  const distance = userLocation && getRinkDistance(mainRink, userLocation);
  const addressParts = [
    escapeHtml(formatAddress(mainRink)),
    ...(distance === null ? [] : [`<strong>${formatDistance(distance, t)}</strong>`]),
  ];
  const destination = lat !== undefined && lng !== undefined ? `${lat},${lng}` : address;
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
  const rows = rinks.map((rink) => rinkRowHtml(rink, t)).join("");

  return `
    <div class="park" data-location-key="${getLocationKey(mainRink) ?? ""}">
      ${parkPictureHtml(rinks.some((rink) => rink.isOpen))}
      <h2 class="park-name" tabindex="-1">${escapeHtml(name)}</h2>
      <a class="all-rinks" href="${t.homePath}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>${t.allRinks}</a>
      <p class="park-address">${partsHtml(addressParts)}</p>
      <div class="park-links">
        <a class="chip" data-count="directions" href="${directionsUrl}" target="_blank" rel="noopener noreferrer"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 20v-7a3 3 0 0 1 3-3h11M15 6l4 4-4 4" /></svg>${t.directions}</a>
        <a class="chip" data-count="city-page" href="${escapeHtml(hyperlink)}" target="_blank" rel="noopener noreferrer">${t.cityPage}<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg></a>
      </div>
      <ul class="park-rinks">${rows}</ul>
      ${parkUpdatedHtml(rinks, latest, t)}
    </div>
    <section class="nearby">
      <h3>${t.nearbyRinks.replace("{name}", () => escapeHtml(name))}</h3>
      ${nearby.places.map((place) => nearbyCardHtml(place, t)).join("")}
      ${hiddenRinksHtml(nearby.hiddenRinkCount, t, { isEmpty: nearby.places.length === 0 })}
    </section>
  `;
}
