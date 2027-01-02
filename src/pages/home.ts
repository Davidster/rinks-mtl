import { env } from "../env.js";
import { MONTREAL_URLS } from "../parsers/montrealRinks.js";
import { CANDIAC_URLS } from "../parsers/candiacRinks.js";
import { CARIGNAN_URLS } from "../parsers/carignanRinks.js";
import { COTE_SAINT_LUC_URLS } from "../parsers/coteSaintLucRinks.js";
import { DORVAL_URLS } from "../parsers/dorvalRinks.js";
import { POINTE_CLAIRE_URLS } from "../parsers/pointeClaireRinks.js";
import { COLORS_KEY } from "../public/colorScheme.js";
import {
  filterRinks,
  filtersFromQuery,
  getMainRink,
  type FilterState,
  type Rink,
} from "../public/rinkFilters.js";
import {
  escapeHtml,
  formatAddress,
  maintenanceChipText,
  openCountText,
  parkDetailsHtml,
  rinksListHtml,
} from "../public/rinkText.js";
import { getClientTranslations } from "../public/translations.js";
import { getPublicUrl, PUBLIC_VERSION } from "../publicFiles.js";
import { logoSvg } from "./logo.js";
import type { ParkPage } from "./parkPage.js";
import { getTranslations, type Language, type Translations } from "./translations.js";

/** Where GoatCounter gets the visits. They can be seen at https://patinoiresmtl.goatcounter.com. */
const GOATCOUNTER_URL = "https://patinoiresmtl.goatcounter.com/count";

const SITE_NAME = "Patinou";

/** Where the rinks come from, which the information window and the page about our bot say */
export const SOURCES = [
  { city: "Montréal", urls: MONTREAL_URLS },
  { city: "Pointe-Claire", urls: POINTE_CLAIRE_URLS },
  { city: "Côte-Saint-Luc", urls: COTE_SAINT_LUC_URLS },
  { city: "Dorval", urls: DORVAL_URLS },
  { city: "Candiac", urls: CANDIAC_URLS },
  { city: "Carignan", urls: CARIGNAN_URLS },
];

const CHEVRON_ICON = `<svg class="chip-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>`;

// For the page's colors: like the device, light or dark
const HALF_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" /></svg>`;
const SUN_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></svg>`;
const MOON_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></svg>`;

/**
 * Generates the button that replaces a chip menu's chevron while it has a selection, and clears it.
 */
function chipClearButton(t: Translations): string {
  return `<button type="button" class="chip-clear" aria-label="${t.clearFilter}"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>`;
}

const SEARCH_ICON = `<svg class="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>`;

/**
 * Generates the search box.
 * @param idPrefix - Prefix for element IDs (empty for desktop, "mobile-" for mobile)
 */
function searchBoxHtml(
  idPrefix: string,
  t: Translations,
  { searchTerm }: Pick<FilterState, "searchTerm">
): string {
  return `
        <div class="search-box">
          ${SEARCH_ICON}
          <input type="text" id="${idPrefix}search-input" data-count="search" placeholder="${t.searchPlaceholder}" aria-label="${t.searchPlaceholder}" enterkeyhint="search" autocomplete="off" value="${escapeHtml(searchTerm)}" />
          <span class="search-placeholder" aria-hidden="true">${t.shortSearchPlaceholder}</span>
          <button type="button" class="search-box-clear${searchTerm.trim() ? "" : " hidden"}" id="${idPrefix}search-clear" aria-label="${t.clearSearch}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>`;
}

/**
 * Generates the filters as a row of chips. The chips wrap plain checkboxes and a select, which the
 * filtering and URL code reads. They already look like map.ts will make them, or they would move
 * while the page loads.
 * @param idPrefix - Prefix for element IDs (empty for desktop, "mobile-" for mobile)
 * @param rinks - Null if there are none yet
 */
function filterChipsHtml(
  idPrefix: string,
  t: Translations,
  filters: FilterState,
  rinks: readonly Rink[] | null
): string {
  const { showOpenOnly, showMultipleRinks, lastUpdatedFilter } = filters;
  const clientT = getClientTranslations(t.lang);
  const getChecked = (isChecked: boolean): string => (isChecked ? " checked" : "");
  const getSelection = (hasSelection: boolean): string => (hasSelection ? " has-selection" : "");
  const openCheckboxId = `${idPrefix}show-open-only`;
  const multipleCheckboxId = `${idPrefix}show-multiple-rinks`;
  const lastUpdatedSelectId = `${idPrefix}last-updated-filter`;
  const maintenanceOptions = Object.entries(clientT.maintenanceOptions);

  return `
        <div class="filter-chips">
          <!-- Sorts instead of filtering. Hidden by map.ts if the browser can't give locations. -->
          <label class="chip near-me-chip">
            <input type="checkbox" class="chip-input" id="${idPrefix}near-me" data-count="near-me" />
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 4L4 11l7 2 2 7z" /></svg>${t.nearMe}
          </label>
          <label class="chip">
            <input type="checkbox" class="chip-input" id="${openCheckboxId}" data-count="filter-open"${getChecked(showOpenOnly)} />
            <span class="status-dot" aria-hidden="true"></span><span>${t.showOpenOnly}<span id="${idPrefix}open-count">${idPrefix && rinks ? openCountText(rinks) : ""}</span></span>
          </label>
          <details class="maintenance-menu chip-menu${getSelection(lastUpdatedFilter !== "all")}">
            <summary class="chip">
              <span class="maintenance-summary">${maintenanceChipText(lastUpdatedFilter, clientT)}</span>
              ${CHEVRON_ICON}
              ${chipClearButton(t)}
            </summary>
            <div class="chip-menu-panel" role="radiogroup" aria-label="${clientT.recentMaintenance}">
              ${maintenanceOptions
                .map(
                  ([value, label]) =>
                    `<label><input type="radio" name="${idPrefix}maintenance-choice" value="${value}"${value === "all" ? "" : ' data-count="filter-updated"'}${getChecked(value === lastUpdatedFilter)} />${label}</label>`
                )
                .join("")}
            </div>
            <!-- The filter code reads and syncs this select; the radios above drive it -->
            <select id="${lastUpdatedSelectId}" hidden>
              ${maintenanceOptions.map(([value]) => `<option value="${value}"${value === lastUpdatedFilter ? " selected" : ""}></option>`).join("")}
            </select>
          </details>
          <label class="chip">
            <input type="checkbox" class="chip-input" id="${multipleCheckboxId}" data-count="filter-multiple"${getChecked(showMultipleRinks)} />${t.showMultipleRinks}
          </label>
        </div>
  `;
}

/**
 * Generates the switch above a list that includes the rinks with no update time. map.ts shows it and writes
 * its name while a filter leaves some out.
 * @param idPrefix - Prefix for element IDs (empty for desktop, "mobile-" for mobile)
 */
function undatedSwitchHtml(idPrefix: string): string {
  return `<label class="switch undated-switch" hidden><span></span><input type="checkbox" role="switch" id="${idPrefix}include-undated" data-count="filter-undated" /></label>`;
}

/**
 * Generates what search engines read about a park: its name, address and position.
 */
function getParkData({ name, address, city, lat, lng }: Rink, url: string): object {
  return {
    "@context": "https://schema.org",
    "@type": "SportsActivityLocation",
    name,
    url,
    address: {
      "@type": "PostalAddress",
      ...(address ? { streetAddress: address } : {}),
      addressLocality: city,
      addressRegion: "QC",
      addressCountry: "CA",
    },
    geo: { "@type": "GeoCoordinates", latitude: lat, longitude: lng },
  };
}

/**
 * Generates the text that search engines may show below a park's title.
 */
function getParkDescription(
  rinks: readonly Rink[],
  mainRink: Rink,
  { parkDescription }: Translations
): string {
  const { name, city } = mainRink;
  const types = [...new Set(rinks.map((rink) => rink.type))].join(", ");
  const texts = { park: `${name}, ${formatAddress(mainRink)}`, city, types };
  return parkDescription.replace(
    /\{(park|city|types)\}/g,
    (_, blank: keyof typeof texts) => texts[blank]
  );
}

/**
 * Generates what loads GoatCounter's script, only on the live site. It doesn't count anything by itself
 * (no_onload): visits.ts does, without the address's query.
 */
export function goatCounterScript(isLive: boolean): string {
  return isLive
    ? `<script async src="/count.js" fetchpriority="low" data-goatcounter="${GOATCOUNTER_URL}" data-goatcounter-settings='{"no_onload": true}'></script>`
    : "";
}

interface PageContent {
  /** All of them, in the page's language. Null if there are none yet. */
  readonly rinks?: readonly Rink[] | null;
  /** The link's filters, like "?open=true" */
  readonly query?: string;
  /** The park whose details are open, if this is its page */
  readonly park?: ParkPage | null;
  /** Whether this is the live site, which counts its visits. Railway sets the commit. */
  readonly isLive?: boolean;
}

/**
 * Generates the page.
 */
export function homePage(
  lang: Language = "fr",
  { rinks = null, query = "", park = null, isLive = env.COMMIT !== null }: PageContent = {}
): string {
  const clientT = getClientTranslations(lang);
  const parkRink = park && getMainRink(park.rinks);
  const parkHtml = park
    ? parkDetailsHtml(park.rinks, clientT, { userLocation: null, nearby: park.nearby })
    : "";
  const filters = filtersFromQuery(query);
  // For search engines, until map.ts replaces it. Links with filters start with an empty list, rather
  // than show rinks that then disappear.
  const listRinks = park || query !== "" || !rinks ? [] : rinks;
  const listHtml = rinksListHtml(filterRinks(listRinks, filters, null), clientT, {
    allRinks: listRinks,
    searchTerm: "",
    userLocation: null,
  });
  const errorHtml = "";
  const t = getTranslations(lang);
  const siteUrl = env.SITE_URL;
  const alternateLang: Language = lang === "fr" ? "en" : "fr";
  const paths = park?.paths ?? { fr: "/fr", en: "/en" };
  const currentUrl = `${siteUrl}${paths[lang] ?? clientT.homePath}`;
  const alternateLinks = [lang, alternateLang, "x-default"].flatMap((hreflang) => {
    const path = paths[hreflang === "en" ? "en" : "fr"];
    return path === null
      ? []
      : [`<link rel="alternate" hreflang="${hreflang}" href="${siteUrl}${path}">`];
  });
  const title = escapeHtml(
    parkRink ? clientT.parkTitle.replace("{name}", () => parkRink.name) : clientT.siteTitle
  );
  const description = escapeHtml(
    parkRink ? getParkDescription(park.rinks, parkRink, t) : t.metaDescription
  );
  const imageUrl = `${siteUrl}/share-${lang}.jpg`;
  const sourceLinks = SOURCES.map(
    ({ city, urls }) =>
      `<a href="${urls[lang]}" target="_blank" rel="noopener noreferrer">${city}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg></a>`
  );
  const sourcesHtml = [sourceLinks.slice(0, -1).join(t.nextCity), sourceLinks.at(-1)].join(
    t.lastCity
  );

  // Generate structured data (JSON-LD)
  const siteData = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: SITE_NAME,
    alternateName:
      lang === "fr"
        ? "Carte des patinoires extérieures de Montréal"
        : "Montreal Outdoor Hockey Rinks Map",
    description: t.metaDescription,
    url: currentUrl,
    applicationCategory: "MapApplication",
    operatingSystem: "Web",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "CAD",
    },
    provider: {
      "@type": "Organization",
      name: SITE_NAME,
    },
    about: {
      "@type": "SportsActivityLocation",
      name:
        lang === "fr" ? "Patinoires extérieures à Montréal" : "Outdoor Hockey Rinks in Montreal",
      address: {
        "@type": "PostalAddress",
        addressLocality: "Montreal",
        addressRegion: "QC",
        addressCountry: "CA",
      },
    },
  };
  const structuredData = parkRink ? getParkData(parkRink, currentUrl) : siteData;

  return `
<!DOCTYPE html>
<html lang="${t.htmlLang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  
  <!-- Favicon -->
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="alternate icon" href="/favicon.svg">
  <!-- When someone adds the site to their phone's home screen -->
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <meta name="apple-mobile-web-app-title" content="${SITE_NAME}">
  
  <!-- Primary SEO Meta Tags -->
  <title>${title}</title>
  <meta name="title" content="${title}">
  <meta name="description" content="${description}">
  <meta name="author" content="${SITE_NAME}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${currentUrl}">
  
  <!-- Open Graph / Facebook -->
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:url" content="${currentUrl}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:image" content="${imageUrl}">
  <meta property="og:image:width" content="2400">
  <meta property="og:image:height" content="1260">
  <meta property="og:locale" content="${lang === "fr" ? "fr_CA" : "en_CA"}">
  <meta property="og:locale:alternate" content="${lang === "fr" ? "en_CA" : "fr_CA"}">
  
  <!-- Twitter -->
  <meta property="twitter:card" content="summary_large_image">
  <meta property="twitter:url" content="${currentUrl}">
  <meta property="twitter:title" content="${title}">
  <meta property="twitter:description" content="${description}">
  <meta property="twitter:image" content="${imageUrl}">
  
  <!-- Bilingual Support -->
  ${alternateLinks.join("\n  ")}
  
  <!-- Structured Data -->
  <script type="application/ld+json">
    ${JSON.stringify(structuredData, null, 2).replace(/</g, "\\u003c")}
  </script>
  
  <script src="https://maps.googleapis.com/maps/api/js?key=${env.GOOGLE_MAPS_FRONTEND_API_KEY}&amp;v=quarterly"></script>
  <script type="importmap">
    {
      "imports": {
        "fuse.js": "https://esm.sh/fuse.js@7"
      }
    }
  </script>
  <script>
    // Hides "Near me" before it shows, where map.ts would remove it. That is only without HTTPS, like
    // while testing on a phone.
    document.documentElement.classList.toggle("no-location", !window.isSecureContext);
    // Makes the page dark before it shows, if the visitor chose that, or if the device is and they didn't
    // choose. public/colorScheme.ts follows both afterwards.
    let colors = null;
    try {
      colors = window.localStorage.getItem("${COLORS_KEY}");
    } catch {
      // The browser blocks storage
    }
    document.documentElement.classList.toggle(
      "dark",
      colors === "dark" ||
        (colors !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches)
    );
  </script>
  <style>
    /* Every color has a name here, with its dark version below. BRANDING.md says why they look like this. */
    :root {
      /* Surfaces */
      --page: #f5f5f5;
      --surface: white;
      --card: white;
      --list-background: #eef1f4;
      --field: #f1f3f5;
      --hover: #f1f3f5;
      --close-hover: #f0f2f4;
      --clear-hover: #e3e7ea;
      --toast: #2c3e50;
      /* Lines */
      --line: #e3e7ea;
      --faint-line: #eceff1;
      --card-line: #dbe1e6;
      --card-line-hover: #b9c3cb;
      --chip-line: #d5dade;
      --chip-line-hover: #a9b3bb;
      --separator: #cfd5da;
      --handle: #d5d9dd;
      /* Texts */
      --text: #2c3e50;
      --intro-text: #3d4a56;
      --chip-text: #3d4852;
      --muted-text: #5a6570;
      --faint-text: #5f6b76;
      --placeholder: #6b7680;
      --map-icon: #666;
      --map-icon-hover: #333;
      --time-underline: #b4bcc4;
      /* Links, and what is selected */
      --accent: #2477b3;
      --selected-line: #2477b3;
      --button-text: #1d5f8f;
      --selected-text: #1d5f8f;
      --selected: #eaf3fa;
      --selected-hover: rgba(36, 119, 179, 0.15);
      /* Switches, which are orange like the logo's accent */
      --switch-on: #f2672a;
      --switch-on-track: #f9c4ab;
      --switch-off: #747c84;
      --switch-off-track: #cfd5da;
      /* Statuses. The dots' colors are also in public/rinkMarkers.ts. */
      --open-dot: #12813c;
      --open-text: #0f6a31;
      --closed-dot: #747c84;
      --closed-text: #59626a;
      /* Warnings */
      --banner: #ffdf8c;
      --banner-text: #4d3600;
      --old-text: #8a5200;
      --old-underline: #c9a063;
      --highlight: #fff3cd;
    }
    /* The page has this class while it is dark (see the script above) */
    .dark {
      color-scheme: dark;
      --page: #111a21;
      --surface: #1a262f;
      --card: #22313c;
      --list-background: #16212a;
      --field: #22313c;
      --hover: #2a3b47;
      --close-hover: #2a3b47;
      --clear-hover: #334552;
      --toast: #37505f;
      --line: #334552;
      --faint-line: #2a3a46;
      --card-line: #334552;
      --card-line-hover: #51677a;
      --chip-line: #2f404c;
      --chip-line-hover: #4b5f6d;
      --separator: #4b5f6d;
      --handle: #4b5f6d;
      --text: #eaf1f5;
      --intro-text: #d3dde4;
      --chip-text: #eaf1f5;
      --muted-text: #a3b3be;
      --faint-text: #a3b3be;
      --placeholder: #9fb0bb;
      --map-icon: #d3dde4;
      --map-icon-hover: #ffffff;
      --time-underline: #637887;
      --accent: #7cc0ee;
      --selected-line: #5aa9dc;
      --button-text: #7cc0ee;
      --selected-text: #bfe2f8;
      --selected: #1d4059;
      --selected-hover: rgba(124, 192, 238, 0.2);
      --switch-on: #f2672a;
      --switch-on-track: #6b3520;
      --switch-off: #8a9ba8;
      --switch-off-track: #3d505d;
      --open-dot: #35cc74;
      --open-text: #5bd68c;
      --closed-dot: #8a9ba8;
      --closed-text: #a3b3be;
      --banner: #4a3a12;
      --banner-text: #ffe3a0;
      --old-text: #f2bd62;
      --old-underline: #94773f;
      --highlight: #5e4b16;
      /* The logo's letters, and its puck, which is lighter than usual or it would disappear (see logo.ts) */
      --logo-letters: #ffffff;
      --puck-side: #5f7888;
      --puck-top: #9db2be;
    }
    .no-location .near-me-chip {
      display: none;
    }
    * {
      box-sizing: border-box;
    }
    html, body {
      height: 100%;
      margin: 0;
      padding: 0;
    }
    body {
      /* Without naming Android's font, which sans-serif already is: Google Maps adds its own version of
         it, with other weights, so the titles would get bolder once the map loads */
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Oxygen, Ubuntu, Cantarell, sans-serif;
      background-color: var(--page);
    }
    /* Desktop: the header and the rinks pane on the left, the map filling the right */
    .main-container {
      display: grid;
      grid-template-columns: 380px minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
      height: 100vh;
      height: 100dvh;
    }
    .app-header {
      grid-column: 1;
      grid-row: 1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 20px 6px; /* The logo's letters are as far from the top as from the side */
      background: var(--surface);
      border-right: 1px solid var(--line);
    }
    .app-header h1 {
      margin: 0;
    }
    .logo {
      display: block;
      height: 32px;
      overflow: visible; /* The letter p sticks out */
    }
    .main-content {
      grid-column: 2;
      grid-row: 1 / span 2;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      min-height: 0;
    }
    .sidebar {
      grid-column: 1;
      grid-row: 2;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      background: var(--surface);
      border-right: 1px solid var(--line);
    }
    .sidebar-header {
      position: relative;
      z-index: 10; /* Keeps the rink type menu above the list */
      flex-shrink: 0;
      padding: 8px 20px 14px;
      background: var(--surface);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .error {
      background-color: #e74c3c;
      color: white;
      padding: 15px;
      border-radius: 5px;
      margin-bottom: 20px;
      flex-shrink: 0;
    }
    /* About sheet, opened by the (i) button: a centred card on desktop, a bottom sheet on mobile
       (see the mobile styles) */
    .about-overlay {
      display: flex;
      position: fixed;
      inset: 0;
      z-index: 1500;
      align-items: center;
      justify-content: center;
      padding: 24px;
      box-sizing: border-box;
      background-color: transparent;
      visibility: hidden;
      transition: background-color 0.25s ease-out, visibility 0s 0.25s; /* Hidden once it's gone */
    }
    .about-overlay.open {
      background-color: rgba(20, 30, 40, 0.45);
      visibility: visible;
      transition: background-color 0.25s ease-out;
    }
    .about-overlay:not(.open) .about-sheet {
      opacity: 0;
      transform: translateY(12px) scale(0.98);
    }
    .about-sheet {
      display: flex;
      flex-direction: column;
      gap: 14px;
      width: 100%;
      max-width: 440px;
      max-height: 100%;
      overflow-y: auto;
      box-sizing: border-box;
      padding: 12px 24px 24px; /* The logo's letters are as far from the top as from the side */
      background: var(--surface);
      border-radius: 16px;
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
      color: var(--text);
      transition: opacity 0.2s ease-out, transform 0.2s ease-out;
    }
    .sheet-handle {
      display: none;
      align-self: center;
      width: 40px;
      height: 4px;
      flex-shrink: 0;
      border-radius: 2px;
      background: var(--handle);
    }
    .sheet-header {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .about-sheet > .sheet-handle {
      margin-bottom: -4px;
    }
    .sheet-header h2 {
      margin: 0;
    }
    .sheet-header .sheet-close {
      margin-left: auto;
    }
    .tagline {
      position: relative;
      top: 3px; /* Centered on the logo's letters, without the accent and the p's tail */
      margin: 0;
      font-size: 16px;
      line-height: 1;
      color: var(--muted-text);
      white-space: nowrap;
    }
    .sheet-subtitle {
      margin: 0;
      font-size: 14px;
      line-height: 1.5;
      color: var(--muted-text);
    }
    .sheet-subtitle a {
      color: var(--accent);
      text-decoration: none;
      white-space: nowrap;
    }
    .sheet-subtitle a:hover {
      text-decoration: underline;
    }
    .sheet-subtitle svg {
      margin-left: 3px;
      vertical-align: -1px;
    }
    .sheet-close {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      margin-right: -10px;
      flex-shrink: 0;
      padding: 0;
      border: none;
      border-radius: 50%;
      background: none;
      color: var(--muted-text);
      cursor: pointer;
    }
    .sheet-close:hover {
      background-color: var(--close-hover);
    }
    .about-text {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .intro-text {
      margin: 0;
      font-size: 15px;
      line-height: 1.55;
      color: var(--intro-text);
    }
    .sheet-freshness {
      display: flex;
      align-items: center;
      gap: 7px;
      margin-top: 6px;
      padding-top: 14px;
      border-top: 1px solid var(--line);
      color: var(--muted-text);
      font-size: 13px;
    }
    .sheet-freshness:has(p:empty) {
      display: none;
    }
    .sheet-freshness svg {
      flex-shrink: 0;
    }
    .sheet-freshness p {
      margin: 0;
      line-height: 1.2;
      text-box: trim-both cap alphabetic; /* Centers the capitals themselves on the icon */
    }
    .colors {
      display: flex;
      flex-wrap: wrap; /* The choices go below their title on narrow phones */
      align-items: center;
      justify-content: space-between;
      gap: 8px 16px;
      padding-top: 14px;
      border-top: 1px solid var(--line);
    }
    .colors h3 {
      margin: 0;
      font-size: 14px;
    }
    .colors-options {
      display: flex;
      gap: 6px;
    }
    .colors-options .chip::after {
      content: ""; /* Makes them 44px tall to tap */
      position: absolute;
      inset: -6px 0;
    }
    .colors-options svg {
      flex-shrink: 0;
    }
    /* The smallest phones only have room for the words */
    @media (max-width: 350px) {
      .colors-options svg {
        display: none;
      }
    }
    .counting {
      margin-bottom: -8px;
      border-top: 1px solid var(--line);
      color: var(--muted-text);
      font-size: 13px;
      line-height: 1.5;
    }
    .counting summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: 48px;
      border-radius: 6px;
      list-style: none;
      cursor: pointer;
    }
    .counting summary::-webkit-details-marker {
      display: none;
    }
    .counting summary:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: -2px;
    }
    .counting[open] .chip-chevron {
      transform: rotate(180deg);
    }
    .counting h3 {
      margin: 0;
      color: var(--text);
      font-size: 14px;
    }
    .counting p {
      margin: 0 0 8px;
    }
    .counting a {
      color: var(--accent);
    }
    .switch {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      color: var(--text);
      font-size: 14px;
      cursor: pointer;
    }
    .switch[hidden] {
      display: none;
    }
    .count-switch {
      width: fit-content;
      font-weight: 600;
    }
    .switch input {
      appearance: none;
      position: relative;
      flex-shrink: 0;
      width: 36px;
      height: 24px;
      margin: 0;
      border-radius: 12px;
      background: none;
      cursor: pointer;
    }
    /* The track, which is thinner than the knob */
    .switch input::before {
      content: "";
      position: absolute;
      inset: 5px 1px;
      border-radius: 7px;
      background: var(--switch-off-track);
      transition: background-color 0.15s;
    }
    /* The knob */
    .switch input::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 0;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: var(--switch-off);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
      transition: transform 0.15s, background-color 0.15s;
    }
    .switch input:checked::before {
      background: var(--switch-on-track);
    }
    .switch input:checked::after {
      background: var(--switch-on);
      transform: translateX(16px);
    }
    .switch input:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .switch:has(input:disabled) {
      opacity: 0.6;
      cursor: default;
    }
    .info-button {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      margin: -6px -8px -6px 0; /* Large tap target without making the row taller */
      padding: 0;
      border: none;
      background: none;
      color: var(--faint-text);
      cursor: pointer;
      transition: color 0.2s;
    }
    .info-button:hover {
      color: var(--text);
    }
    .info-button svg {
      width: 17px;
      height: 17px;
    }
    .language-picker {
      display: flex;
      align-items: center;
      flex-shrink: 0;
      font-size: 13px;
      color: var(--faint-text);
    }
    .language-picker a {
      padding: 8px 4px;
      color: var(--faint-text);
      text-decoration: none;
      transition: color 0.2s;
    }
    .language-picker a span {
      display: block;
      line-height: 1;
      text-box: trim-both cap alphabetic; /* Centers the capitals themselves on the icon */
    }
    .language-picker a:hover {
      color: var(--text);
    }
    .language-picker a.active {
      color: var(--accent);
      font-weight: 600;
    }
    .language-picker .separator {
      width: 1px;
      height: 13px;
      margin: 0 1px;
      background: var(--separator);
    }
    .stats {
      background: var(--surface);
      padding: 15px;
      border-radius: 8px;
      margin-bottom: 20px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    .map-container {
      position: relative;
      flex: 1;
      min-height: 0;
      width: 100%;
      overflow: hidden;
    }
    #map {
      height: 100%;
      width: 100%;
    }
    /* Sits above Google's camera button, and looks like it */
    .locate-button {
      position: absolute;
      right: 10px;
      bottom: 74px;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      padding: 0;
      border: none;
      border-radius: 50%;
      background: var(--surface);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
      color: var(--map-icon);
      cursor: pointer;
    }
    .locate-button[hidden] {
      display: none;
    }
    .locate-button:hover {
      color: var(--map-icon-hover);
    }
    .locate-button:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .locating .locate-button,
    .locating .near-me-chip svg {
      color: #4285f4;
      animation: locating 1s ease-in-out infinite alternate;
    }
    @keyframes locating {
      to {
        color: #b9d1fb;
      }
    }
    /* Over the bottom of the map, but not inside it: on phones, the open list covers the map */
    .map-message {
      position: relative;
      z-index: 40;
      grid-column: 2;
      grid-row: 1 / span 2;
      align-self: end;
      justify-self: center;
      max-width: 420px;
      margin: 0 0 32px;
      padding: 10px 16px;
      box-sizing: border-box;
      border-radius: 8px;
      background: var(--toast);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
      color: white;
      font-size: 14px;
      line-height: 1.4;
    }
    .map-message:empty {
      visibility: hidden; /* Not display: none, so that screen readers notice new messages */
    }
    /* Search box */
    .search-box {
      position: relative;
      display: flex;
      align-items: center;
    }
    .search-icon {
      position: absolute;
      left: 12px;
      color: var(--muted-text);
      pointer-events: none;
    }
    .search-box input {
      width: 100%;
      height: 42px;
      padding: 0 38px 0 36px;
      border: 1px solid transparent;
      border-radius: 10px;
      background: var(--field);
      color: var(--text);
      font: inherit;
      font-size: 14px;
    }
    .search-box input::placeholder {
      color: var(--placeholder);
    }
    .search-box input:focus {
      outline: none;
      border-color: var(--accent);
      background: var(--surface);
    }
    .search-box-clear {
      position: absolute;
      right: 6px;
      width: 30px;
      height: 30px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      border: none;
      border-radius: 50%;
      background: none;
      color: var(--muted-text);
      cursor: pointer;
    }
    .search-box-clear:hover {
      background: var(--clear-hover);
      color: var(--text);
    }
    .search-box-clear.hidden {
      display: none;
    }
    /* Filters as a row of chips. Checkbox chips light up when checked. */
    .filter-chips {
      position: relative; /* The rink type menu is positioned against the whole row */
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }
    .chip {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 34px;
      padding: 0 12px;
      border: 1px solid var(--chip-line);
      border-radius: 17px;
      background: var(--surface);
      color: var(--chip-text);
      font-size: 13px;
      line-height: 1; /* Centers the text; the inherited line height sits it low */
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      transition: border-color 0.15s, background-color 0.15s;
    }
    .chip:hover {
      border-color: var(--chip-line-hover);
    }
    .chip[hidden] {
      display: none;
    }
    .chip-input {
      position: absolute;
      opacity: 0;
      width: 1px;
      height: 1px;
      margin: 0;
    }
    .chip:has(.chip-input:focus-visible),
    summary.chip:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .chip:has(.chip-input:checked),
    .chip-menu.has-selection > .chip {
      border-color: var(--selected-line);
      background: var(--selected);
      color: var(--selected-text);
      font-weight: 600;
    }
    .chip-chevron {
      flex-shrink: 0;
      margin-right: -2px;
      transition: transform 0.2s;
    }
    /* While a chip menu has a selection, a clear button takes the chevron's place */
    .chip-clear {
      display: none;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      width: 22px;
      height: 22px;
      margin: 0 -7px 0 -2px;
      padding: 0;
      border: none;
      border-radius: 50%;
      background: none;
      color: inherit;
      cursor: pointer;
    }
    .chip-clear:hover {
      background: var(--selected-hover);
    }
    .chip-menu.has-selection .chip-clear {
      display: flex;
    }
    .chip-menu.has-selection .chip-chevron {
      display: none;
    }
    /* Chip menus, like recent maintenance: a chip that opens a list below the chips */
    .chip-menu > summary {
      list-style: none;
    }
    .chip-menu > summary::-webkit-details-marker {
      display: none;
    }
    .chip-menu[open] .chip-chevron {
      transform: rotate(180deg);
    }
    .chip-menu-panel {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      display: flex;
      flex-direction: column;
      max-height: 320px;
      overflow-y: auto;
      padding: 6px;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: var(--surface);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15);
    }
    .chip-menu-panel label {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 34px;
      padding: 4px 8px;
      border-radius: 6px;
      color: var(--text);
      font-size: 13px;
      cursor: pointer;
    }
    .chip-menu-panel label:hover {
      background: var(--hover);
    }
    .chip-menu-panel label:has(input[type="radio"]:checked) {
      background: var(--selected);
      color: var(--selected-text);
      font-weight: 600;
    }
    .chip-menu-panel input {
      flex-shrink: 0;
      width: 16px;
      height: 16px;
      margin: 0;
      accent-color: var(--accent);
      cursor: pointer;
    }
    /* Results line and list */
    .results-summary {
      flex-shrink: 0;
      margin: 0;
      padding: 10px 20px;
      border-top: 1px solid var(--faint-line);
      border-bottom: 1px solid var(--faint-line);
      color: var(--muted-text);
      font-size: 13px;
      line-height: 1.5; /* Like .rink-status, so that its height never changes */
    }
    /* The warning when the rinks are old or missing (see freshness.ts) */
    .data-warnings {
      flex-shrink: 0;
    }
    .data-warning {
      display: flex;
      gap: 10px;
      padding: 12px 20px;
      background: var(--banner);
      color: var(--banner-text);
      font-size: 14px;
      line-height: 1.4;
    }
    .data-warning svg {
      flex-shrink: 0;
    }
    .data-warning p {
      margin: 0;
    }
    /* The warning says it all, and there is nothing to count */
    .no-rinks .results-summary,
    .no-rinks .rinks-list,
    .no-rinks .mobile-list-header {
      display: none;
    }
    .results-summary strong {
      color: var(--text);
    }
    .status-counts {
      display: flex;
      gap: 16px;
    }
    .status-counts .rink-status {
      font-size: inherit;
    }
    .rinks-list-container {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 14px 16px;
      background: var(--list-background);
    }
    /* A row above the cards, from side to side: this undoes the padding around them */
    .undated-switch {
      justify-content: space-between;
      margin: -14px -16px 14px;
      padding: 4px 20px;
      border-bottom: 1px solid var(--faint-line);
      background: var(--surface);
      line-height: 1.35;
    }
    .rinks-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    /* In place of the rinks, when a search only finds some that the filters hide. Also below a park's
       nearby rinks, when the filters hide closer ones. */
    .no-matches {
      padding: 28px 16px;
      color: var(--muted-text);
      font-size: 14px;
      text-align: center;
    }
    .no-matches p {
      margin: 0 0 14px;
    }
    .show-hidden-rinks {
      min-height: 40px;
      padding: 0 18px;
      border: 1px solid var(--accent);
      border-radius: 20px;
      background: var(--card);
      color: var(--button-text);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .show-hidden-rinks:hover {
      background: var(--selected);
    }
    .show-hidden-rinks:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .rink {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 14px 16px;
      border: 1px solid var(--card-line);
      border-radius: 12px;
      background: var(--card);
      color: var(--text);
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .rink.locatable:hover {
      border-color: var(--card-line-hover);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
    }
    .rink.hidden {
      display: none;
    }
    .rink-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
    }
    .rink-name {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
      line-height: 1.3;
    }
    .rink-name a {
      color: inherit;
      text-decoration: none;
    }
    /* The name's link covers the whole card, so the card is one keyboard-focusable control */
    .rink-name a::after {
      content: "";
      position: absolute;
      inset: 0;
      border-radius: 12px;
    }
    .rink-name a:focus-visible {
      outline: none;
    }
    .rink-name a:focus-visible::after {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .rink-meta {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px;
      margin: 0;
      color: var(--faint-text);
      font-size: 12px;
    }
    .rink-meta .updated-time {
      white-space: nowrap;
    }
    /* Texts with a "·" before all but the first. Each has room for it on its left, which is cut off, so
       that no line starts with one. */
    .parts {
      display: flex;
      flex-wrap: wrap;
      margin-left: -12px;
      clip-path: inset(-6px -6px -6px 12px);
    }
    .parts > span {
      padding-left: 12px;
    }
    .parts-dot {
      display: inline-block;
      width: 12px;
      margin-left: -12px;
      text-align: center;
    }
    .rink-distance {
      flex-shrink: 0;
      color: var(--chip-text);
      font-size: 13px;
      font-weight: 600;
    }
    /* Hover shows the full date and time; a tap swaps it in. The dotted underline hints at that.
       On cards, it sits above the name's link that covers the card. */
    .updated-time {
      position: relative;
      z-index: 1;
      text-decoration: underline dotted var(--time-underline);
      text-underline-offset: 2px;
      cursor: help;
    }
    /* An open rink's date, with a warning sign, when it is old (see public/rinkText.ts) */
    .old-update,
    .park-updated.old {
      color: var(--old-text);
      font-weight: 600;
    }
    .old-update {
      white-space: nowrap;
    }
    .old-update svg {
      margin-right: 3px;
      vertical-align: -2px;
    }
    .old-update .updated-time,
    .old .updated-time {
      text-decoration-color: var(--old-underline);
    }
    .rink .highlight {
      background-color: var(--highlight);
      border-radius: 2px;
    }
    /* The map's dots and words, which this explains (see public/rinkMarkers.ts) */
    .rink-status {
      display: flex;
      align-items: center;
      flex-shrink: 0;
      gap: 6px;
      color: var(--closed-text);
      font-size: 13px;
      font-weight: 600;
      line-height: 1.5;
    }
    .rink-status.open {
      color: var(--open-text);
    }
    .status-dot {
      flex-shrink: 0;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--open-dot);
    }
    .status-dot.closed {
      width: 9px;
      height: 9px;
      background: var(--closed-dot);
    }
    /* How far a phone's details are from halfway (0) to pulled down (1), which folds the picture away.
       Registered so that it can be animated. Older browsers switch at once instead. */
    @property --lowered {
      syntax: "<number>";
      inherits: true;
      initial-value: 0;
    }
    /* A park's details (see public/detailsPanel.ts), in place of the filters and list */
    .details,
    .details-open .sidebar-header,
    .details-open .sidebar > .results-summary,
    .details-open .sidebar > .rinks-list-container {
      display: none;
    }
    .details-open .details {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-height: 0;
    }
    .details-grip,
    .details .data-warnings {
      display: none; /* Only on mobile. On computers, the sidebar has its own warnings. */
    }
    .details-content {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-height: 0;
      overflow-y: auto;
      background: var(--list-background);
      color: var(--text);
    }
    .park {
      position: relative;
      flex-shrink: 0;
      padding: 0 20px 15px;
      border-bottom: 1px solid var(--card-line);
      background: var(--surface);
      font-size: 14px;
    }
    .park-picture {
      display: block;
      width: calc(100% + 40px);
      height: var(--picture-height, 124px);
      margin: 0 -20px 14px;
    }
    .park-name {
      margin: 0;
      font-size: 20px;
      font-weight: 600;
      line-height: 1.3;
      overflow-wrap: break-word;
    }
    .park-name:focus {
      outline: none; /* Only focused to tell screen readers that it's there */
    }
    /* Over the picture, which leaves the park's name the whole width */
    .all-rinks {
      position: absolute;
      top: 12px;
      left: 14px;
      display: flex;
      align-items: center;
      gap: 3px;
      height: 34px;
      padding: 0 14px 0 8px;
      border-radius: 17px;
      background: var(--surface);
      box-shadow: 0 1px 4px rgba(20, 30, 40, 0.35);
      color: var(--button-text);
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
    }
    .all-rinks:hover {
      color: var(--accent);
    }
    .all-rinks:focus-visible,
    .park-links .chip:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .park-address {
      margin: 2px 0 0;
      color: var(--faint-text);
      line-height: 1.4;
    }
    .park-address strong {
      color: var(--text);
      font-weight: 600;
    }
    .park-links {
      display: flex;
      gap: 8px;
      margin: 10px 0 12px;
    }
    .park-links .chip {
      text-decoration: none;
    }
    .park-links .chip::after {
      content: ""; /* Makes them 44px tall to tap */
      position: absolute;
      inset: -6px 0;
    }
    .park-links svg {
      flex-shrink: 0;
    }
    .park-rinks {
      display: flex;
      flex-direction: column;
      gap: 9px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .park-rinks li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .ice-condition {
      color: var(--faint-text);
      font-size: 13px;
      line-height: 1.4;
    }
    .park-updated {
      margin: 11px 0 0;
      color: var(--faint-text);
      font-size: 13px;
      line-height: 1.4;
    }
    .park-updated.old {
      display: flex;
      gap: 7px;
    }
    .park-updated.old svg {
      flex-shrink: 0;
      margin-top: 1px;
    }
    .nearby {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 14px 16px 20px;
    }
    .nearby h3 {
      margin: 0 4px;
      font-size: 15px;
      font-weight: 600;
      line-height: 1.4;
    }
    .nearby .no-matches {
      padding: 6px 0 0;
    }
    .nearby .rink-name {
      font-size: 15px;
    }
    /* Only on mobile: the search in the header, the floating chips and the list sheet */
    .header-search,
    .search-placeholder,
    .mobile-chips,
    .mobile-list {
      display: none;
    }
    .about-sheet:focus {
      outline: none;
    }
    /* Only on computers: what makes a park's details stand out next to the map */
    @media not all and (max-width: 768px) {
      /* A shadow of the sidebar on the map */
      .map-container::before {
        content: "";
        position: absolute;
        inset: 0 auto 0 0;
        z-index: 1;
        width: 7px;
        background: linear-gradient(to right, rgba(20, 30, 40, 0.2), transparent);
        pointer-events: none;
      }
      .details-open .app-header {
        padding-bottom: 16px;
      }
      .appearing > * {
        animation: appearing 0.3s ease-out;
      }
      @keyframes appearing {
        from {
          opacity: 0;
          transform: translateX(-28px);
        }
      }
    }
    /* Mobile responsive styles. The width is also in map.ts (MOBILE_QUERY). */
    @media (max-width: 768px) {
      html {
        /* What shows of the list sheet while it is closed. More with a warning (see map.ts). */
        --peek-height: 64px;
      }
      html, body {
        overflow: hidden;
        height: 100vh;
        height: 100dvh; /* Use dynamic viewport height for mobile browsers */
      }
      /* Only the details in it are for phones too, where they are a sheet */
      .sidebar {
        display: contents;
      }
      .sidebar > :not(.details) {
        display: none;
      }
      .details,
      .details-open .details {
        position: fixed;
        inset: 154px 0 0; /* As high as the list's sheet can go */
        z-index: 25;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        border-radius: 18px 18px 0 0;
        background: var(--surface);
        box-shadow: 0 -2px 12px rgba(0, 0, 0, 0.2);
        transform: translateY(100%);
        visibility: hidden;
        transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.3, 1), visibility 0s 0.28s, --lowered 0s 0.28s;
        --picture-height: 124px;
      }
      .details-open .details {
        transform: translateY(29%); /* Also in sheetDrag.ts */
        visibility: visible;
        transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.3, 1), --lowered 0.28s cubic-bezier(0.2, 0.8, 0.3, 1);
      }
      .details-full .details {
        transform: translateY(0);
      }
      .details-low .details {
        transform: translateY(calc(100% - var(--details-low-height))); /* Set by detailsPanel.ts */
        --lowered: 1;
      }
      /* Over the picture, on which it is white. It is gray on white, once the picture is out of sight. */
      .details-grip {
        position: absolute;
        inset: 0 0 auto;
        z-index: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        height: 24px;
        --gray: var(--lowered, 0);
      }
      .details-grip.past-picture,
      .details:has(> .data-warnings:not(:empty)) .details-grip {
        --gray: 1;
      }
      .details-grip.past-picture {
        background: var(--surface);
      }
      .details-grip .sheet-handle {
        background: rgb(calc(255 - 42 * var(--gray)) calc(255 - 38 * var(--gray)) calc(255 - 34 * var(--gray)) / calc(0.8 + 0.2 * var(--gray)));
      }
      .details-content {
        scroll-padding-top: 24px; /* The grip covers it */
      }
      /* Pulling the sheet down moves the picture up out of it, until the name is right below the grip:
         21px from the top (also in detailsPanel.ts), rather than 14px below the picture */
      .details-content > * {
        transform: translateY(calc(var(--lowered, 0) * (7px - var(--picture-height))));
      }
      .park-picture {
        opacity: calc(1 - var(--lowered, 0));
      }
      /* Without the picture, the button goes next to the name. It fades out, moves halfway there, and
         fades in again. */
      .park {
        --moved: clamp(0, 1000 * (var(--lowered, 0) - 0.5), 1);
      }
      .measuring-low .park {
        --moved: 1; /* See detailsPanel.ts */
      }
      .all-rinks {
        top: calc(20px + var(--moved) * (var(--picture-height) - 10px));
        left: calc(14px + var(--moved) * (100% - 20px));
        box-shadow: 0 1px 4px rgba(20, 30, 40, calc(0.35 * (1 - var(--moved))));
        opacity: max(1 - 3 * var(--lowered, 0), 3 * var(--lowered, 0) - 2);
        transform: translateX(calc(-100% * var(--moved)));
      }
      .all-rinks::after {
        content: ""; /* Makes it 44px tall to tap */
        position: absolute;
        inset: -5px 0;
      }
      .park-name {
        padding-right: calc(112px * var(--moved));
      }
      .details .data-warnings {
        display: block;
        margin-top: 24px; /* Below the grip */
      }
      .details .data-warnings:empty {
        display: none;
      }
      .details-open:not(.details-full) .details-content {
        overflow-y: hidden; /* Pulling it up shows the rest */
      }
      /* The header floats over the map as a bar, with the filter chips below. The list is a
         sheet that stops under those, so they also filter it while open. While it is closed, its
         header still shows at the bottom of the screen, and the map ends above that so that
         Google's logo stays visible. */
      .main-container {
        height: calc(100vh - var(--peek-height));
        height: calc(100dvh - var(--peek-height));
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
        overflow: hidden;
      }
      .main-content {
        grid-column: 1;
        grid-row: 1;
      }
      .app-header {
        position: fixed;
        top: 10px;
        left: 12px;
        right: 12px;
        z-index: 30;
        align-items: stretch;
        gap: 0;
        height: 48px;
        padding: 0;
        border: none;
        border-radius: 14px;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
      }
      .app-header:has(.search-box input:focus-visible) {
        box-shadow: 0 0 0 2px var(--accent);
      }
      /* The logo is in the middle of the bar, with as much space above the accent as below the
         letter p. The search takes its place while the bar has the class searching (see map.ts). */
      .app-header h1 {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, calc(-50% - 2px));
        pointer-events: none;
      }
      .app-header .logo {
        height: 36px;
      }
      .searching .logo,
      .searching .search-open,
      .app-header:not(.searching) .search-box {
        display: none;
      }
      .header-search {
        display: block;
        flex: 1;
        min-width: 0;
      }
      .search-open {
        position: relative;
        width: 48px;
        height: 100%;
        padding: 0;
        border: none;
        border-radius: 14px;
        background: none;
        cursor: pointer;
      }
      .search-open:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: -2px;
      }
      .header-search .search-box {
        height: 100%;
      }
      .header-search .search-icon {
        top: 14px;
        left: 14px;
        width: 20px;
        height: 20px;
      }
      .app-header .search-box input,
      .app-header .search-box input:focus {
        height: 100%;
        padding: 0 40px 0 43px;
        border: none;
        border-radius: 14px;
        background: none;
        font-size: 16px; /* iPhones zoom the page in on inputs with smaller text */
        /* Centers the letters of the typed text; measured in public/home.ts */
        transform: translateY(var(--search-text-shift, 0px));
      }
      /* An input's own placeholder can't be centered on its letters, which sit higher or lower
         depending on the phone's font. So this shows a copy of it instead. */
      .app-header .search-box input::placeholder {
        color: transparent;
      }
      .app-header .search-box input:placeholder-shown + .search-placeholder {
        display: block;
        position: absolute;
        top: 50%;
        left: 43px;
        transform: translateY(-50%);
        color: var(--faint-text);
        font-size: 14px;
        line-height: 1;
        text-box: trim-both cap alphabetic;
        white-space: nowrap;
        pointer-events: none;
      }
      /* It also closes the search, so it is there before anything is typed */
      .app-header .search-box-clear,
      .app-header .search-box-clear.hidden {
        display: flex;
        right: 0;
        width: 40px;
        height: 100%;
      }
      /* The bar ends with a link to the other language and the about button */
      .language-picker {
        margin: 8px 0 8px auto;
        border-left: 1px solid transparent;
      }
      .searching .language-picker {
        border-color: var(--line);
      }
      .language-picker .active,
      .language-picker .separator {
        display: none;
      }
      .language-picker a,
      .language-picker .info-button {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 48px;
        margin: -8px 0; /* The buttons are as tall as the bar, unlike the line before them */
        padding: 0;
      }
      /* The paddings leave the same space before, between and after the two */
      .language-picker a {
        padding-left: 7px;
        color: var(--accent);
        font-weight: 600;
      }
      .language-picker .info-button {
        padding-right: 8px;
      }
      .language-picker .info-button svg {
        width: 20px;
        height: 20px;
      }
      /* One row of chips that scrolls sideways. The part that scrolls must not be the part with the
         position and z-index: Safari would clip the chip menus to it, even though they are fixed
         (https://bugs.webkit.org/show_bug.cgi?id=160953). */
      .mobile-chips {
        display: block;
        position: fixed;
        top: 62px;
        left: 0;
        right: 0;
        z-index: 30;
      }
      .mobile-chips-scroller {
        padding: 5px 12px;
        overflow-x: auto;
        scrollbar-width: none;
        scroll-behavior: smooth;
      }
      .mobile-chips-scroller::-webkit-scrollbar {
        display: none;
      }
      .mobile-chips .filter-chips {
        position: static;
        flex-wrap: nowrap;
        width: max-content;
        margin: 0;
      }
      /* The chips that are on come first, or they could be out of sight and forgotten. They keep their order. */
      .mobile-chips .chip:has(.chip-input:checked),
      .mobile-chips .chip-menu.has-selection {
        order: -1;
      }
      .mobile-chips .chip {
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18);
      }
      /* Makes the chips 44px tall to tap */
      .mobile-chips .chip::after {
        content: "";
        position: absolute;
        inset: -6px 0;
      }
      .mobile-chips .chip-clear {
        position: relative;
        z-index: 1;
      }
      /* Fixed, because the scrolling row would clip it */
      .mobile-chips .chip-menu-panel {
        position: fixed;
        top: 108px;
        left: 12px;
        right: 12px;
        max-height: calc(100dvh - 204px);
      }
      .mobile-chips .chip-menu-panel label {
        min-height: 44px;
        font-size: 14px;
      }
      .mobile-list {
        position: fixed;
        inset: 0;
        z-index: 20;
        display: block;
        padding-top: 154px; /* Below the chips, with a strip of map to tap */
        overflow: hidden;
        pointer-events: none; /* While closed, the map is usable around the sheet's header */
      }
      .list-open .mobile-list {
        pointer-events: auto;
      }
      .mobile-list-sheet {
        position: relative;
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow: hidden;
        padding-top: 8px;
        border-radius: 18px 18px 0 0;
        background: var(--surface);
        box-shadow: 0 -2px 12px rgba(0, 0, 0, 0.2);
        pointer-events: auto;
        transform: translateY(calc(100% - var(--peek-height)));
        transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.3, 1);
      }
      .list-open .mobile-list-sheet {
        transform: translateY(0);
      }
      .list-half .mobile-list-sheet {
        transform: translateY(29%); /* Also in sheetDrag.ts */
      }
      .list-half .mobile-list .rinks-list-container {
        overflow-y: hidden; /* Pulling it up shows the rest */
      }
      .undated-switch {
        padding: 4px 16px; /* Lines up with the header */
      }
      .details .data-warning {
        padding: 10px 20px;
      }
      .mobile-list .data-warning {
        margin-top: 8px;
        padding: 10px 16px;
      }
      /* Without rinks, there is nothing to open. Hiding the handle also stops it from being pulled. */
      .no-rinks .mobile-list .sheet-handle {
        display: none;
      }
      .no-rinks .mobile-list-sheet {
        background: var(--banner);
      }
      .no-rinks .mobile-list .data-warning {
        margin-top: 0;
        padding-bottom: 16px;
      }
      .mobile-list-header {
        display: flex;
        align-items: center;
        flex-shrink: 0;
        height: 52px; /* With the handle above it, as tall as --peek-height */
        padding: 0 16px 4px;
        border-bottom: 1px solid var(--faint-line);
      }
      .mobile-list-header .results-summary {
        flex: 1;
        padding: 0;
        border: none;
        font-size: 15px;
      }
      .list-toggle svg {
        transform: rotate(180deg);
        transition: transform 0.28s;
      }
      .list-open .list-toggle svg {
        transform: none;
      }
      .map-message {
        grid-column: 1;
        grid-row: 1;
        max-width: calc(100% - 24px);
        margin-bottom: 88px;
      }
      .map-container {
        flex: 1;
        min-height: 0;
        height: 0; /* Force flexbox to calculate height */
      }
      .locate-button {
        right: 12px;
        bottom: 30px;
        width: 44px;
        height: 44px;
      }
      /* The about card becomes a bottom sheet */
      .about-overlay {
        align-items: flex-end;
        padding: 0;
      }
      .about-overlay:not(.open) .about-sheet {
        opacity: 1;
        transform: translateY(100%);
      }
      .about-sheet {
        transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.3, 1);
        max-width: none;
        max-height: 90%;
        padding: 8px 20px 24px;
        border-radius: 20px 20px 0 0;
        box-shadow: 0 -6px 24px rgba(0, 0, 0, 0.25);
      }
      .sheet-handle {
        display: block;
      }
      /* What a mouse can drag a sheet by (see sheetDrag.ts); a finger can use the whole sheet */
      .sheet-grip {
        cursor: grab;
        user-select: none;
      }
      .about-sheet,
      .details-content,
      .mobile-list .rinks-list-container {
        overscroll-behavior: contain; /* Pulling down moves the sheet instead of refreshing */
      }
      .stats {
        padding: 10px;
        margin-bottom: 10px;
        font-size: 0.9em;
        flex-shrink: 0;
      }
      .error {
        flex-shrink: 0;
      }
    }
    /* What floats over the map is almost the same color as its land, so its shadows are much stronger than
       the light ones: they are all that shows where it ends */
    .dark .about-sheet {
      box-shadow: 0 0 4px rgba(0, 0, 0, 0.5), 0 2px 18px rgba(0, 0, 0, 0.6);
    }
    .dark .locate-button,
    .dark .map-message {
      box-shadow: 0 1px 7px rgba(0, 0, 0, 0.5);
    }
    /* So bright at night that it would be all that one sees. The one for closed rinks is darker already. */
    .dark .park-picture:not(:has(.closed-sign)) {
      filter: brightness(0.82);
    }
    @media (max-width: 768px) {
      .dark .app-header,
      .dark .mobile-list-sheet,
      .dark .details {
        box-shadow: 0 0 4px rgba(0, 0, 0, 0.5), 0 2px 18px rgba(0, 0, 0, 0.6);
      }
      .dark .mobile-chips .chip {
        box-shadow: 0 1px 7px rgba(0, 0, 0, 0.5);
      }
      /* From white over the picture to --handle, like the light one above */
      .dark .details-grip .sheet-handle {
        background: rgb(calc(255 - 180 * var(--gray)) calc(255 - 160 * var(--gray)) calc(255 - 146 * var(--gray)) / calc(0.8 + 0.2 * var(--gray)));
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .locating .locate-button,
      .locating .near-me-chip svg,
      .appearing > * {
        animation: none;
      }
      .mobile-list-sheet,
      .details,
      .details-open .details,
      .list-toggle svg,
      .about-overlay,
      .about-overlay.open,
      .about-sheet {
        transition: none;
      }
      .mobile-chips-scroller {
        scroll-behavior: auto;
      }
    }
  </style>
</head>
<body${park ? ' class="details-open"' : ""}>
  <div class="main-container">
    <header class="app-header${filters.searchTerm.trim() ? " searching" : ""}" id="app-header">
      <h1>${logoSvg()}<span class="visually-hidden">${t.welcomeTitle}</span></h1>
      <div class="header-search">
        <button type="button" class="search-open" id="mobile-search-open" aria-label="${t.openSearch}">${SEARCH_ICON}</button>
        ${searchBoxHtml("mobile-", t, filters)}
      </div>
      <div class="language-picker">
        <a href="${paths.fr ?? "/fr"}" class="language-link ${lang === "fr" ? "active" : ""}" data-lang="fr" lang="fr"${lang === "fr" ? ' aria-current="page"' : ""}><span>FR</span></a>
        <span class="separator"></span>
        <a href="${paths.en ?? "/en"}" class="language-link ${lang === "en" ? "active" : ""}" data-lang="en" lang="en"${lang === "en" ? ' aria-current="page"' : ""}><span>EN</span></a>
        <button type="button" class="info-button" id="info-button" data-count="about" aria-label="${t.aboutThisMap}" aria-controls="about-overlay">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-5" />
            <path d="M12 7.5h.01" />
          </svg>
        </button>
      </div>
    </header>
    <div class="mobile-chips" id="mobile-chips">
      <div class="mobile-chips-scroller">
        ${filterChipsHtml("mobile-", t, filters, rinks)}
      </div>
    </div>
    <div class="main-content">
      <div class="about-overlay" id="about-overlay">
        <div class="about-sheet" id="about-sheet" tabindex="-1" aria-labelledby="about-title">
          <div class="sheet-handle sheet-grip" aria-hidden="true"></div>
          <div class="sheet-header sheet-grip">
            <h2 id="about-title">${logoSvg()}<span class="visually-hidden">${t.aboutThisMap}</span></h2>
            <!-- Explains the name, so it's in French on the English page too -->
            <p class="tagline" lang="fr">On patine où?</p>
            <button type="button" class="sheet-close" id="about-close" aria-label="${t.close}">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <!-- Only shown in the sheet, but always in the page's HTML for search engines -->
          <div class="about-text">
            <p class="intro-text">${t.introText}</p>
            <p class="sheet-subtitle">
              ${t.welcomeSubtitle} ${sourcesHtml}.
            </p>
          </div>
          <div class="sheet-freshness">
            <svg width="15" height="15" viewBox="1.5 1.5 21 21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M12 6.5V12l3.5 2" /></svg>
            <!-- Filled by freshness.ts -->
            <p id="data-freshness"></p>
          </div>
          <!-- See public/colorScheme.ts -->
          <div class="colors" role="radiogroup" aria-labelledby="colors-title">
            <h3 id="colors-title">${t.colors}</h3>
            <div class="colors-options">
              <label class="chip"><input type="radio" class="chip-input" name="colors" value="auto" checked />${HALF_ICON}${t.automaticColors}</label>
              <label class="chip"><input type="radio" class="chip-input" name="colors" value="light" data-count="colors-light" />${SUN_ICON}${t.lightColors}</label>
              <label class="chip"><input type="radio" class="chip-input" name="colors" value="dark" data-count="colors-dark" />${MOON_ICON}${t.darkColors}</label>
            </div>
          </div>
          <details class="counting" id="counting">
            <summary><h3>${t.countingTitle}</h3>${CHEVRON_ICON}</summary>
            <p>${t.countingWhy}</p>
            <p>${t.countingWhat.replace("{goatcounter}", '<a href="https://www.goatcounter.com/help/privacy" target="_blank" rel="noopener noreferrer">GoatCounter</a>')}</p>
            <p>${t.countingChoice}</p>
            <!-- See public/visits.ts -->
            <label class="switch count-switch"><input type="checkbox" role="switch" id="count-visits" checked />${t.allowAnalytics}</label>
          </details>
        </div>
      </div>
      ${errorHtml}
      <div class="map-container" id="map-container">
        <div id="map"></div>
        <!-- Shown by map.ts if the browser can give locations -->
        <button type="button" class="locate-button" id="locate-button" data-count="locate" aria-label="${t.showMyLocation}" title="${t.showMyLocation}" hidden>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="7" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" /></svg>
        </button>
      </div>
    </div>
    <p class="map-message" id="map-message" role="status"></p>
    <aside class="sidebar">
      <div class="sidebar-header">
        ${searchBoxHtml("", t, filters)}
        ${filterChipsHtml("", t, filters, rinks)}
      </div>
      <!-- Filled by freshness.ts. Always there, so that screen readers notice new warnings -->
      <div class="data-warnings" role="status"></div>
      <!-- The space keeps the list from moving down when map.ts fills this -->
      <p class="results-summary" aria-live="polite">&nbsp;</p>
      <div class="rinks-list-container">
        ${undatedSwitchHtml("")}
        <div class="rinks-list" id="rinks-list">${listHtml}</div>
      </div>
      <!-- A park's details, shown while the body has the class details-open. Filled by map.ts, except
           at first on the park's own page. -->
      <div class="details" id="details">
        <div class="details-grip sheet-grip" id="details-grip" aria-hidden="true"><div class="sheet-handle"></div></div>
        <div class="data-warnings" role="status"></div>
        <div class="details-content" id="details-content">${parkHtml}</div>
      </div>
    </aside>
  </div>
  <!-- The list on mobile, a bottom sheet that is open while the body has the class list-open, or
       halfway open while it has list-half -->
  <div class="mobile-list" id="mobile-list"${park ? " inert" : ""}>
    <div class="mobile-list-sheet" id="mobile-list-sheet">
      <div class="sheet-handle sheet-grip" aria-hidden="true"></div>
      <div class="data-warnings sheet-grip" id="mobile-data-warnings" role="status"></div>
      <div class="mobile-list-header sheet-grip" id="mobile-list-header">
        <p class="results-summary" aria-live="polite"></p>
        <button type="button" class="sheet-close list-toggle" id="list-toggle" aria-label="${t.rinksList}" aria-controls="mobile-list-scroller" aria-expanded="false">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </div>
      <div class="rinks-list-container" id="mobile-list-scroller" inert>
        ${undatedSwitchHtml("mobile-")}
        <div class="rinks-list" id="mobile-rinks-list">
          <!-- Rinks list will be populated by JavaScript -->
        </div>
      </div>
    </div>
  </div>
  <script type="module">
    // Pass language to client-side code
    window.__LANG__ = "${lang}";
    window.__VERSION__ = "${PUBLIC_VERSION}";
  </script>
  <script type="module" src="${getPublicUrl("home.js")}"></script>
  <script type="module" src="${getPublicUrl("map.js")}"></script>
  ${goatCounterScript(isLive)}
</body>
</html>
`;
}
