import type Fuse from "fuse.js";
import { getClientTranslations, getCurrentLanguage } from "./translations.js";
import { flyTo } from "./flyTo.js";
import { shiftByPixels } from "./mapGeometry.js";
import { createDotLayer, type DotLayer, type DotPlace } from "./dotLayer.js";
import {
  createSearchIndex,
  filterRinks,
  filtersFromQuery,
  filtersToQuery,
  getLocationKey,
  groupByLocation,
  type FilteredRink,
  type FilterState,
  type LastUpdatedFilter,
  type Rink,
} from "./rinkFilters.js";
import { showFreshness } from "./freshness.js";
import { followRinks } from "./liveRinks.js";
import { getDotRadius } from "./rinkMarkers.js";
import { escapeHtml, highlightText, updatedTimeHtml } from "./rinkText.js";
import { makeSheetDraggable } from "./sheetDrag.js";
import {
  canRequestUserLocation,
  distanceKm,
  getViewAroundUser,
  requestUserLocation,
  showUserLocation,
  type LocationFailure,
} from "./userLocation.js";

/** A place on the map with the rinks there that match the filters */
interface RinkLocation extends DotPlace {
  readonly key: string; // From getLocationKey
  readonly rinks: readonly Rink[];
}

// Vector maps can't be styled in code. The "rinks-light" style linked to this map ID in the Google
// Cloud console hides points of interest other than parks. The ID is public, and has to belong to
// the same Google Cloud project as the API key.
const MAP_ID = "3556b6f13e3d1e54d86ffe4c";

// When the page uses its mobile layout. The same width is in the styles in pages/home.ts.
const MOBILE_QUERY = window.matchMedia("(max-width: 768px)");

// Zoom level used when focusing a rink, from the list or the map
const RINK_FOCUS_ZOOM = 15;

// Visitors farther than this from every rink aren't in Montreal, so they see the whole city
const MAX_RINK_DISTANCE_KM = 3;
// When the page opens, the map shows the visitor with this many of the closest places to skate, as
// long as that needs a zoom level in this range
const NEARBY_LOCATION_COUNT = 3;
const MIN_NEARBY_ZOOM = 12;
const MAX_NEARBY_ZOOM = 15;

// The locations of the rinks that match the filters
let locations: readonly RinkLocation[] = [];
let dotLayer: DotLayer<RinkLocation> | null = null;
let infoWindows: google.maps.InfoWindow[] = [];
let map: google.maps.Map | null = null;
let cancelFlight: (() => void) | null = null;
// Whether the visitor has moved the map or picked a rink, so it shouldn't move by itself anymore
let isMapInUse = false;
// Where the visitor is shown on the map
let userLocation: google.maps.LatLngLiteral | null = null;
let mapMessageTimeout: ReturnType<typeof setTimeout> | null = null;
// Location of the last opened info window, or null while flying to a rink
let shownLocationKey: string | null = null;
// Location whose rinks are outlined in the lists: the open popup's, or the one being flown to
let selectedLocationKey: string | null = null;
let rinks: readonly Rink[] = [];
// Whether the rinks have loaded. The city can also have none.
let hasRinks = false;
// The open popup's HTML, to tell whether new rinks change it
let popupHtml = "";
// The list as it was last rendered, for when the page changes between its two layouts
let listHtml = "";
let searchTimeout: ReturnType<typeof setTimeout> | null = null;
let fuse: Fuse<Rink> | null = null;
// Total rinks per type label in the current language, in order; not affected by other filters
let typeCounts: ReadonlyMap<string, number> = new Map();

/**
 * Gets translations for the current language (lazy-loaded).
 */
function getT() {
  return getClientTranslations(getCurrentLanguage());
}

/**
 * Gets which of Google's buttons to show. On mobile they would be under our own controls, and
 * pinching does the same.
 */
function getMapControls(): google.maps.MapOptions {
  return { fullscreenControl: !MOBILE_QUERY.matches, cameraControl: !MOBILE_QUERY.matches };
}

/**
 * Gets the height that the search bar and chips cover at the top of the map: 0 on desktop, where
 * they are in the sidebar.
 */
function getTopInset(): number {
  return document.getElementById("mobile-chips")?.getBoundingClientRect().bottom ?? 0;
}

/**
 * Initializes the Google Map.
 */
function initMap(): void {
  if (!map) {
    // Center map on Montreal
    const montreal = { lat: 45.5017, lng: -73.5673 };
    map = new google.maps.Map(document.getElementById("map") as HTMLElement, {
      zoom: 11,
      center: montreal,
      mapTypeControl: false,
      streetViewControl: false,
      ...getMapControls(),
      // Vector maps load while the zoom is changing, which the "fly to" animation relies on.
      // Google falls back to a raster map on devices that don't support them.
      renderingType: "VECTOR",
      mapId: MAP_ID,
    });
    const t = getT();
    const words = { open: t.statusOpen, closed: t.statusClosed };
    // Fly to the location, then open its info window
    dotLayer = createDotLayer(map, words, ({ key, position }) =>
      focusLocation(key, position, { shouldFocus: false })
    );
    for (const eventName of ["pointerdown", "wheel", "keydown"]) {
      map.getDiv().addEventListener(eventName, () => (isMapInUse = true), {
        capture: true,
        once: true,
        passive: true,
      });
    }
  }

  // Render everything (filters rinks and shows their dots)
  render();
}

/**
 * Shows a visitor who is in Montreal on the map, and moves it to them and the rinks around them. It
 * doesn't move if they started using it while the browser was asking for their permission.
 */
function showNeighborhood(location: google.maps.LatLngLiteral | LocationFailure): void {
  if (!map || typeof location === "string") {
    return;
  }
  const isInMontreal = rinks.some(
    ({ lat, lng }) =>
      lat !== undefined &&
      lng !== undefined &&
      distanceKm(location, { lat, lng }) <= MAX_RINK_DISTANCE_KM
  );
  if (!isInMontreal) {
    return;
  }
  userLocation = location;
  showUserLocation(map, location);
  if (!isMapInUse) {
    flyToNeighborhood(location);
  }
}

/**
 * Flies the map to the visitor, zoomed to show the rinks around them.
 */
function flyToNeighborhood(position: google.maps.LatLngLiteral): void {
  if (!map) {
    return;
  }
  // Only count the rinks that match the filters, which can come from the URL
  const closest = locations
    .map((location) => location.position)
    .sort((a, b) => distanceKm(position, a) - distanceKm(position, b))
    .slice(0, NEARBY_LOCATION_COUNT);
  const { center, zoom } = getViewAroundUser(map, position, closest, {
    minZoom: MIN_NEARBY_ZOOM,
    maxZoom: MAX_NEARBY_ZOOM,
    topInset: getTopInset(),
  });
  cancelFlight?.();
  cancelFlight = flyTo(map, center, zoom);
}

/**
 * Handles clicks on the location button: flies back to the visitor, wherever they are, or explains
 * why it can't. A location that is already known is used right away and updated afterwards.
 */
async function handleLocateClick(button: HTMLElement): Promise<void> {
  if (!map || button.classList.contains("locating")) {
    return;
  }
  isMapInUse = true;
  const wasKnown = userLocation !== null;
  if (userLocation) {
    flyToNeighborhood(userLocation);
  }

  button.classList.add("locating");
  const location = await requestUserLocation();
  button.classList.remove("locating");

  if (typeof location === "string") {
    if (!wasKnown) {
      const t = getT();
      showMapMessage(location === "denied" ? t.locationDenied : t.locationUnavailable);
    }
    return;
  }
  userLocation = location;
  showUserLocation(map, location);
  if (!wasKnown) {
    flyToNeighborhood(location);
  }
}

/**
 * Shows a message over the map for a few seconds.
 */
function showMapMessage(text: string): void {
  const element = document.getElementById("map-message");
  if (!element) {
    return;
  }
  if (mapMessageTimeout) {
    clearTimeout(mapMessageTimeout);
  }
  element.textContent = text;
  mapMessageTimeout = setTimeout(() => (element.textContent = ""), 6000);
}

/**
 * Formats a rink's status like on the map: a green or gray dot and a word.
 */
function rinkStatus(rink: Rink): string {
  const t = getT();
  return rink.isOpen
    ? `<span class="rink-status open"><span class="status-dot" aria-hidden="true"></span>${t.statusOpen}</span>`
    : `<span class="rink-status"><span class="status-dot closed" aria-hidden="true"></span>${t.statusClosed}</span>`;
}

/**
 * Formats a single rink for the sidebar list. A rink on the map is one button (its name, stretched
 * over the card) that flies to it; one that isn't links to the city's page instead.
 */
function formatRink(rink: Rink, index: number, searchTerm: string): string {
  const nameHtml = highlightText(rink.name, searchTerm);
  const locationKey = getLocationKey(rink);
  const classes = [
    "rink",
    rink.isOpen ? "open" : "closed",
    locationKey !== null ? "locatable" : "",
    locationKey !== null && locationKey === selectedLocationKey ? "selected" : "",
  ].join(" ");
  const name =
    locationKey !== null
      ? `<button type="button">${nameHtml}</button>`
      : `<a href="${escapeHtml(rink.hyperlink)}" target="_blank" rel="noopener noreferrer">${nameHtml}</a>`;

  return `
    <div class="${classes}" data-rink-index="${index}" data-is-open="${rink.isOpen}" data-location-key="${locationKey ?? ""}">
      <div class="rink-head">
        <h3 class="rink-name">${name}</h3>
        ${rinkStatus(rink)}
      </div>
      <p class="rink-type">${highlightText(rink.type, searchTerm)}</p>
      <p class="rink-meta">${highlightText(rink.address, searchTerm)} · ${updatedTimeHtml(rink, getT(), { capitalizeFirst: true })}</p>
    </div>
  `;
}

/**
 * Shows which location's popup is open by outlining its rinks in the lists.
 */
function setSelectedLocation(locationKey: string | null): void {
  selectedLocationKey = locationKey;
  document.querySelectorAll<HTMLElement>(".rink[data-location-key]").forEach((element) => {
    element.classList.toggle(
      "selected",
      locationKey !== null && element.dataset.locationKey === locationKey
    );
  });
}

interface InfoWindowParts {
  /** Shown in the popup's header row, next to its close button */
  readonly header: HTMLElement;
  readonly content: string;
}

/**
 * Creates the popup for the rinks at one location: the park's name and address, one row per rink
 * with its status, when it was last updated, and links to directions and the city's page.
 */
function createInfoWindowContent(rinks: readonly Rink[]): InfoWindowParts {
  const t = getT();
  const header = document.createElement("div");
  header.className = "rink-popup-header";

  const firstRink = rinks[0];
  if (!firstRink) {
    header.textContent = t.noRinkInfo;
    return { header, content: "" };
  }

  const title = document.createElement("h2");
  title.textContent = firstRink.name;
  const address = document.createElement("p");
  address.textContent = firstRink.address || t.unknown;
  header.append(title, address);

  // The most recent update across the location's rinks
  const latest = rinks.reduce((a, b) => ((b.lastUpdated ?? "") > (a.lastUpdated ?? "") ? b : a));
  const rows = rinks
    .map((rink) => `<li><span>${escapeHtml(rink.type)}</span>${rinkStatus(rink)}</li>`)
    .join("");
  const directionsUrl =
    firstRink.lat !== undefined && firstRink.lng !== undefined
      ? `https://www.google.com/maps/dir/?api=1&destination=${firstRink.lat},${firstRink.lng}`
      : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(firstRink.address)}`;

  const content = `
    <div class="rink-popup">
      <ul>${rows}</ul>
      <p class="rink-popup-updated">${t.updated} ${updatedTimeHtml(latest, t, { capitalizeFirst: false })}</p>
      <div class="rink-popup-actions">
        <a class="primary" href="${directionsUrl}" target="_blank" rel="noopener noreferrer">${t.directions}</a>
        <a class="secondary" href="${escapeHtml(firstRink.hyperlink)}" target="_blank" rel="noopener noreferrer">${t.cityPage}<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg></a>
      </div>
    </div>
  `;
  return { header, content };
}

/**
 * Moves the map if needed so that a popup is on screen, below the mobile search bar and chips.
 * @param header - The popup's header, from createInfoWindowContent
 */
function panToPopup(header: HTMLElement): void {
  const { left, top } = header.getBoundingClientRect();
  const right = document.querySelector(".rink-popup")?.getBoundingClientRect().right ?? left;
  const margin = 28; // The popup's own padding, and some space around it
  const x = Math.min(0, left - margin) + Math.max(0, right + margin - window.innerWidth);
  const y = Math.min(0, top - margin - getTopInset());
  if (x !== 0 || y !== 0) {
    map?.panBy(x, y);
  }
}

/**
 * Opens the info window for a location, closing any that are already open.
 * @param shouldFocus - Whether to move the keyboard's place to it
 */
function openInfoWindow(location: RinkLocation, shouldFocus: boolean): void {
  infoWindows.forEach((iw) => iw.close());

  const { header, content } = createInfoWindowContent(location.rinks);
  popupHtml = header.outerHTML + content;
  const isMobile = MOBILE_QUERY.matches;
  const dotRadius = getDotRadius(RINK_FOCUS_ZOOM, location.isOpen);
  const infoWindow = new google.maps.InfoWindow({
    headerContent: header,
    content,
    position: location.position,
    pixelOffset: new google.maps.Size(0, -dotRadius), // Points to the top of the dot
    maxWidth: 320,
    disableAutoPan: isMobile, // Google would pan it to the top of the map, under our search bar
  });
  infoWindow.addListener("closeclick", () => setSelectedLocation(null));
  if (isMobile) {
    const listener = infoWindow.addListener("domready", () => {
      listener.remove(); // It also happens when updateInfoWindow changes the content
      window.requestAnimationFrame(() => panToPopup(header));
    });
  }
  infoWindow.open({ map, shouldFocus });

  // Store reference to close later
  infoWindows = [infoWindow];
  shownLocationKey = location.key;
  setSelectedLocation(location.key);
}

/**
 * Updates the open info window, if there is one, after its location's rinks may have changed. Closes
 * it if they are gone.
 */
function updateInfoWindow(): void {
  const infoWindow = infoWindows.find((iw) => iw.isOpen);
  if (!infoWindow) {
    return;
  }
  const location = locations.find(({ key }) => key === shownLocationKey);
  if (!location) {
    infoWindow.close();
    setSelectedLocation(null);
    return;
  }
  const { header, content } = createInfoWindowContent(location.rinks);
  if (header.outerHTML + content !== popupHtml) {
    popupHtml = header.outerHTML + content;
    infoWindow.setHeaderContent(header);
    infoWindow.setContent(content);
  }
}

/**
 * Flies the map to a rink and opens its info window.
 */
function focusRink(rink: Rink): void {
  const locationKey = getLocationKey(rink);
  if (locationKey !== null && rink.lat !== undefined && rink.lng !== undefined) {
    focusLocation(locationKey, { lat: rink.lat, lng: rink.lng }, { shouldFocus: true });
  }
}

/**
 * Flies the map to a location and opens its info window, whether it was clicked in the list or
 * on the map.
 * @param shouldFocus - Whether to move the keyboard's place to the info window. Dots can't be clicked
 *   with the keyboard, and the browser would draw an outline around the info window.
 */
function focusLocation(
  locationKey: string,
  position: google.maps.LatLngLiteral,
  { shouldFocus }: { readonly shouldFocus: boolean }
): void {
  if (!map) {
    return;
  }

  isMapInUse = true;
  const currentZoom = map.getZoom() ?? 0;
  const openRinkInfoWindow = (): void => {
    // Look the location up now, since filtering changes which rinks it has
    const location = locations.find(({ key }) => key === locationKey);
    if (location) {
      openInfoWindow(location, shouldFocus);
    }
  };

  // Don't move if we're already there (e.g. another rink at the same location). The map is
  // slightly off-center to fit the info window, so flying would move it back and forth.
  if (
    shownLocationKey === locationKey &&
    currentZoom >= RINK_FOCUS_ZOOM &&
    map.getBounds()?.contains(position)
  ) {
    if (!infoWindows.some((iw) => iw.isOpen)) {
      openRinkInfoWindow();
    }
    return;
  }

  cancelFlight?.();
  infoWindows.forEach((iw) => iw.close());
  shownLocationKey = null;
  setSelectedLocation(locationKey); // Show the clicked card as selected while flying

  // On mobile, stop with the rink below the middle, so that its info window fits under the chips
  const zoom = Math.max(currentZoom, RINK_FOCUS_ZOOM);
  const center = shiftByPixels(position, { x: 0, y: -getTopInset() }, zoom);

  // Only open the info window at the end, since opening it pans the map to fit it
  cancelFlight = flyTo(map, center, zoom, { onArrive: openRinkInfoWindow });
}

/**
 * Handles clicks in the rinks list by focusing the clicked rink on the map.
 */
function handleRinksListClick(event: Event): void {
  const target = event.target as HTMLElement;

  // Let links to the rink's page behave normally, and let a tap on the update time show the full
  // date and time instead
  if (target.closest("a, .updated-time")) {
    return;
  }

  if (target.closest(".show-hidden-rinks")) {
    clearFilters();
    // The button is gone, so keep the keyboard's place in the list
    (event.currentTarget as HTMLElement)
      .querySelector<HTMLElement>(".rink-name button")
      ?.focus({ preventScroll: true });
    return;
  }

  const rinkElement = target.closest<HTMLElement>(".rink.locatable");
  const rink = rinkElement ? rinks[Number(rinkElement.dataset.rinkIndex)] : undefined;
  if (!rink) {
    return;
  }

  setMobileListOpen(false); // On mobile, the list covers the map
  focusRink(rink);
}

/**
 * Shows the locations of filtered rinks on the map, each as one dot.
 */
function renderDots(
  filteredRinks: readonly FilteredRink[],
  { keepPopup }: { readonly keepPopup: boolean }
): void {
  if (!dotLayer) {
    return;
  }

  if (!keepPopup) {
    // The popup's rinks may be filtered out now
    infoWindows.forEach((iw) => iw.close());
    infoWindows = [];
  }

  const locationGroups = groupByLocation(filteredRinks.map(({ rink }) => rink));
  locations = Array.from(locationGroups).flatMap(([locationKey, rinksAtLocation]) => {
    const firstRink = rinksAtLocation[0];
    if (!firstRink || firstRink.lat === undefined || firstRink.lng === undefined) {
      return [];
    }
    return [
      {
        key: locationKey,
        rinks: rinksAtLocation,
        position: { lat: firstRink.lat, lng: firstRink.lng },
        isOpen: rinksAtLocation.some((r) => r.isOpen),
        // Rinks are named after their park, so those at one place often have the same name
        title: [...new Set(rinksAtLocation.map((r) => r.name))].join(", "),
      },
    ];
  });
  // These are in the list's order, so its first rinks are the first to get a word next to their dot
  dotLayer.setPlaces(locations);
  updateInfoWindow();
}

/**
 * Generates HTML for the rinks list based on filtered rinks.
 */
function generateRinksListHtml(filteredRinks: readonly FilteredRink[], searchTerm: string): string {
  return filteredRinks.map(({ rink, index }) => formatRink(rink, index, searchTerm)).join("");
}

/**
 * Generates what the list shows when nothing matches: if a search only finds rinks that the filters
 * hide, a button that turns the filters off.
 */
function generateNoMatchesHtml(searchTerm: string): string {
  if (!searchTerm) {
    return "";
  }
  const withoutFilters: FilterState = {
    showOpenOnly: false,
    showMultipleRinks: false,
    selectedTypes: [],
    searchTerm,
    lastUpdatedFilter: "all",
  };
  const hiddenCount = filterRinks(rinks, withoutFilters, fuse).length;
  if (hiddenCount === 0) {
    return "";
  }
  const t = getT();
  const buttonText = (hiddenCount === 1 ? t.showHiddenOne : t.showHiddenOther).replace(
    "{n}",
    String(hiddenCount)
  );
  return `<div class="no-matches"><p>${t.noMatchesWithFilters}</p><button type="button" class="show-hidden-rinks">${buttonText}</button></div>`;
}

/**
 * Gets the types whose checkboxes are checked.
 */
function getSelectedTypes(): readonly string[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>('#type-filter input[type="checkbox"]:checked')
  ).map((cb) => cb.value);
}

/**
 * Gets current filter state from the DOM, or null if there is nothing to filter yet.
 */
function getFilterState(): FilterState | null {
  const checkbox = document.getElementById("show-open-only") as HTMLInputElement;
  const multipleRinksCheckbox = document.getElementById("show-multiple-rinks") as HTMLInputElement;
  const searchInput = document.getElementById("search-input") as HTMLInputElement;
  const mobileSearchInput = document.getElementById("mobile-search-input") as HTMLInputElement;
  const lastUpdatedSelect = document.getElementById("last-updated-filter") as HTMLSelectElement;

  if (!checkbox || !multipleRinksCheckbox || !hasRinks) {
    return null;
  }

  const lastUpdatedFilter = (lastUpdatedSelect?.value || "all") as LastUpdatedFilter;

  // Read search term from mobile input if it exists and has a value, otherwise use desktop input
  const searchTerm = mobileSearchInput?.value.trim() || searchInput?.value.trim() || "";

  return {
    showOpenOnly: checkbox.checked,
    showMultipleRinks: multipleRinksCheckbox.checked,
    selectedTypes: getSelectedTypes(),
    searchTerm,
    lastUpdatedFilter,
  };
}

/**
 * Fills a type filter container with one checkbox per type label. The checkbox value is the
 * city's exact label; the visible text adds the number of rinks with that label.
 */
function populateTypeCheckboxes(
  containerId: string,
  checkboxIdPrefix: string,
  selectedTypes: readonly string[],
  onChange: () => void
): void {
  const container = document.getElementById(containerId);
  if (!container) {
    return;
  }
  container.innerHTML = "";
  typeCounts.forEach((rinkCount, type) => {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = type;
    checkbox.id = `${checkboxIdPrefix}${type.replace(/\s+/g, "-")}`;
    checkbox.checked = selectedTypes.includes(type);
    checkbox.addEventListener("change", onChange);

    const text = document.createElement("span");
    text.textContent = type;
    const count = document.createElement("span");
    count.className = "type-count";
    count.textContent = ` (${rinkCount})`;
    text.appendChild(count);

    label.appendChild(checkbox);
    label.appendChild(text);
    container.appendChild(label);
  });
}

/**
 * Updates each collapsed type filter's summary to show how many types are checked, so a filter
 * set from a shared link is visible without opening it. No types checked means all types.
 */
function updateTypeFilterSummaries(): void {
  document.querySelectorAll<HTMLDetailsElement>(".type-filter-details").forEach((details) => {
    const summary = details.querySelector<HTMLElement>(".type-filter-summary");
    if (!summary) {
      return;
    }
    const checkedCount = details.querySelectorAll('input[type="checkbox"]:checked').length;
    const label = summary.dataset.label ?? "";
    const template =
      (checkedCount === 1 ? summary.dataset.selectedOne : summary.dataset.selectedOther) ?? "{n}";
    summary.textContent =
      checkedCount === 0 ? label : `${label} (${template.replace("{n}", String(checkedCount))})`;
    details.classList.toggle("has-selection", checkedCount > 0);
  });
}

/**
 * Makes each maintenance menu match its hidden select, which the filter code sets from the URL
 * and syncs between desktop and mobile: the chip shows the chosen option and its radio is checked.
 */
function updateMaintenanceMenus(): void {
  document.querySelectorAll<HTMLDetailsElement>(".maintenance-menu").forEach((menu) => {
    const select = menu.querySelector("select");
    const summary = menu.querySelector(".maintenance-summary");
    if (!select || !summary) {
      return;
    }
    summary.textContent = select.selectedOptions[0]?.textContent ?? "";
    menu.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((radio) => {
      radio.checked = radio.value === select.value;
    });
    menu.classList.toggle("has-selection", select.value !== "all");
  });
}

/**
 * Updates the line above each list: "3 open, 219 closed" with the map's dots, which explains them,
 * or "3 of 222 rinks" when filtered.
 */
function updateResultsSummaries(filteredRinks: readonly FilteredRink[]): void {
  const t = getT();
  const total = rinks.length;
  const shown = filteredRinks.length;
  let html: string;
  if (shown === total) {
    const openCount = rinks.filter((rink) => rink.isOpen).length;
    const closedCount = total - openCount;
    const plurals = new Intl.PluralRules(t.locale); // Zero is singular in French
    const openText = plurals.select(openCount) === "one" ? t.openCountOne : t.openCountOther;
    const closedText =
      plurals.select(closedCount) === "one" ? t.closedCountOne : t.closedCountOther;
    html = `<span class="status-counts"><span class="rink-status open"><span class="status-dot" aria-hidden="true"></span>${openText.replace("{n}", String(openCount))}</span> <span class="rink-status"><span class="status-dot closed" aria-hidden="true"></span>${closedText.replace("{n}", String(closedCount))}</span></span>`;
  } else {
    html = t.shownOfTotal
      .replace("{shown}", `<strong>${shown}</strong>`)
      .replace("{total}", String(total));
  }
  document.querySelectorAll(".results-summary").forEach((element) => {
    element.innerHTML = html;
  });
}

/**
 * Renders the list for phones or the one for computers, whichever is on screen. The other one stays
 * empty, since rendering every rink takes a while on phones.
 */
function renderList(): void {
  const desktopList = document.getElementById("rinks-list");
  const mobileList = document.getElementById("mobile-rinks-list");
  if (desktopList && mobileList) {
    desktopList.innerHTML = MOBILE_QUERY.matches ? "" : listHtml;
    mobileList.innerHTML = MOBILE_QUERY.matches ? listHtml : "";
  }
}

/**
 * Renders the entire page: filters rinks and updates both the list and the map's dots.
 * @param keepPopup - Whether to update the open popup, rather than close it
 */
function render({ keepPopup = false }: { readonly keepPopup?: boolean } = {}): void {
  const filterState = getFilterState();
  if (!filterState) {
    return;
  }

  syncFiltersToMobile();
  updateTypeFilterSummaries();
  updateMaintenanceMenus();

  // Update URL with current filter state
  const query = filtersToQuery(filterState, typeCounts.size);
  window.history.replaceState({}, "", window.location.pathname + query);

  const filteredRinks = filterRinks(rinks, filterState, fuse);
  listHtml =
    filteredRinks.length > 0
      ? generateRinksListHtml(filteredRinks, filterState.searchTerm)
      : generateNoMatchesHtml(filterState.searchTerm);
  renderList();
  updateResultsSummaries(filteredRinks);

  if (map) {
    renderDots(filteredRinks, { keepPopup });
  }
}

/**
 * Applies the filter - triggers a full re-render.
 */
function applyFilter(): void {
  render();
}

/**
 * Debounced search function.
 */
function handleSearch(): void {
  if (searchTimeout) {
    clearTimeout(searchTimeout);
  }

  searchTimeout = setTimeout(() => {
    // Sync search value between desktop and mobile inputs
    const searchInput = document.getElementById("search-input") as HTMLInputElement;
    const mobileSearchInput = document.getElementById("mobile-search-input") as HTMLInputElement;

    if (searchInput && mobileSearchInput) {
      // Sync based on which one was just focused/typed into
      if (document.activeElement === mobileSearchInput) {
        searchInput.value = mobileSearchInput.value;
      } else if (document.activeElement === searchInput) {
        mobileSearchInput.value = searchInput.value;
      } else {
        // If neither is focused, sync mobile -> desktop (mobile takes precedence on mobile)
        if (mobileSearchInput.value.trim()) {
          searchInput.value = mobileSearchInput.value;
        } else {
          mobileSearchInput.value = searchInput.value;
        }
      }
    }

    applyFilter();
    updateClearButton();
  }, 300);
}

/**
 * Updates the visibility of the clear button based on search input value.
 */
function updateClearButton(): void {
  const searchInput = document.getElementById("search-input") as HTMLInputElement;
  const mobileSearchInput = document.getElementById("mobile-search-input") as HTMLInputElement;
  const clearButton = document.getElementById("search-clear");
  const mobileClearButton = document.getElementById("mobile-search-clear");

  if (searchInput && clearButton) {
    if (searchInput.value.trim()) {
      clearButton.classList.remove("hidden");
    } else {
      clearButton.classList.add("hidden");
    }
  }

  if (mobileSearchInput && mobileClearButton) {
    if (mobileSearchInput.value.trim()) {
      mobileClearButton.classList.remove("hidden");
    } else {
      mobileClearButton.classList.add("hidden");
    }
  }
}

/**
 * Clears the search input and applies the filter.
 */
function clearSearch(): void {
  const searchInput = document.getElementById("search-input") as HTMLInputElement;
  const mobileSearchInput = document.getElementById("mobile-search-input") as HTMLInputElement;
  if (searchInput) {
    searchInput.value = "";
  }
  if (mobileSearchInput) {
    mobileSearchInput.value = "";
  }
  updateClearButton();
  applyFilter();
}

/**
 * Turns every filter off, but keeps the search. Rendering copies this to the mobile filters.
 */
function clearFilters(): void {
  document
    .querySelectorAll<HTMLInputElement>(
      "#show-open-only, #show-multiple-rinks, #type-filter input[type='checkbox']"
    )
    .forEach((checkbox) => {
      checkbox.checked = false;
    });
  const lastUpdatedSelect = document.getElementById("last-updated-filter");
  if (lastUpdatedSelect instanceof HTMLSelectElement) {
    lastUpdatedSelect.value = "all";
  }
  applyFilter();
}

function isMobileListOpen(): boolean {
  return document.body.classList.contains("list-open");
}

/**
 * Opens the mobile list sheet, or lowers it so that only its header shows. The search bar and chips
 * stay usable above it.
 */
function setMobileListOpen(isOpen: boolean): void {
  // Without rinks, the sheet is only a warning (see freshness.ts)
  const isEmpty = document.body.classList.contains("no-rinks");
  if (isOpen === isMobileListOpen() || (isOpen && isEmpty)) {
    return;
  }
  const toggle = document.getElementById("list-toggle");
  const mapContainer = document.getElementById("map-container");
  const list = document.getElementById("mobile-list-scroller");
  if (!toggle || !mapContainer || !list) {
    return;
  }

  if (!isOpen) {
    const focused = document.activeElement;
    if (focused instanceof HTMLInputElement) {
      focused.blur(); // Hides the phone's keyboard
    } else if (list.contains(focused)) {
      toggle.focus({ preventScroll: true });
    }
  }
  document.body.classList.toggle("list-open", isOpen);
  toggle.setAttribute("aria-expanded", String(isOpen));
  // Keeps the keyboard and screen readers out of what is covered or off screen
  mapContainer.inert = isOpen;
  list.inert = !isOpen;
}

/**
 * Copies the desktop filters, which hold the current state, to the mobile ones. The search text is
 * handled separately, so that a filter can't undo what is being typed.
 */
function syncFiltersToMobile(): void {
  const desktopCheckbox = document.getElementById("show-open-only") as HTMLInputElement;
  const desktopMultipleCheckbox = document.getElementById(
    "show-multiple-rinks"
  ) as HTMLInputElement;
  const desktopTypeCheckboxes = document.getElementById("type-filter");
  const desktopLastUpdatedSelect = document.getElementById(
    "last-updated-filter"
  ) as HTMLSelectElement;

  const mobileCheckbox = document.getElementById("mobile-show-open-only") as HTMLInputElement;
  const mobileMultipleCheckbox = document.getElementById(
    "mobile-show-multiple-rinks"
  ) as HTMLInputElement;
  const mobileTypeCheckboxes = document.getElementById("mobile-type-filter");
  const mobileLastUpdatedSelect = document.getElementById(
    "mobile-last-updated-filter"
  ) as HTMLSelectElement;

  if (desktopCheckbox && mobileCheckbox) {
    mobileCheckbox.checked = desktopCheckbox.checked;
  }
  if (desktopMultipleCheckbox && mobileMultipleCheckbox) {
    mobileMultipleCheckbox.checked = desktopMultipleCheckbox.checked;
  }
  if (desktopTypeCheckboxes && mobileTypeCheckboxes) {
    // Sync type checkboxes by value
    const desktopCheckboxes = Array.from(
      desktopTypeCheckboxes.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    );
    const mobileCheckboxes = Array.from(
      mobileTypeCheckboxes.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    );

    desktopCheckboxes.forEach((desktopCb) => {
      const mobileCb = mobileCheckboxes.find((cb) => cb.value === desktopCb.value);
      if (mobileCb) {
        mobileCb.checked = desktopCb.checked;
      }
    });
  }
  if (desktopLastUpdatedSelect && mobileLastUpdatedSelect) {
    mobileLastUpdatedSelect.value = desktopLastUpdatedSelect.value;
  }
}

/**
 * Syncs mobile filter values to desktop filters and applies them.
 */
function syncFiltersFromMobile(): void {
  const desktopCheckbox = document.getElementById("show-open-only") as HTMLInputElement;
  const desktopMultipleCheckbox = document.getElementById(
    "show-multiple-rinks"
  ) as HTMLInputElement;
  const desktopTypeCheckboxes = document.getElementById("type-filter");
  const desktopSearchInput = document.getElementById("search-input") as HTMLInputElement;
  const desktopLastUpdatedSelect = document.getElementById(
    "last-updated-filter"
  ) as HTMLSelectElement;

  const mobileCheckbox = document.getElementById("mobile-show-open-only") as HTMLInputElement;
  const mobileMultipleCheckbox = document.getElementById(
    "mobile-show-multiple-rinks"
  ) as HTMLInputElement;
  const mobileTypeCheckboxes = document.getElementById("mobile-type-filter");
  const mobileSearchInput = document.getElementById("mobile-search-input") as HTMLInputElement;
  const mobileLastUpdatedSelect = document.getElementById(
    "mobile-last-updated-filter"
  ) as HTMLSelectElement;

  if (mobileCheckbox && desktopCheckbox) {
    desktopCheckbox.checked = mobileCheckbox.checked;
  }
  if (mobileMultipleCheckbox && desktopMultipleCheckbox) {
    desktopMultipleCheckbox.checked = mobileMultipleCheckbox.checked;
  }
  if (mobileTypeCheckboxes && desktopTypeCheckboxes) {
    // Sync type checkboxes by value
    const mobileCheckboxes = Array.from(
      mobileTypeCheckboxes.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    );
    const desktopCheckboxes = Array.from(
      desktopTypeCheckboxes.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    );

    mobileCheckboxes.forEach((mobileCb) => {
      const desktopCb = desktopCheckboxes.find((cb) => cb.value === mobileCb.value);
      if (desktopCb) {
        desktopCb.checked = mobileCb.checked;
      }
    });
  }
  if (mobileSearchInput && desktopSearchInput) {
    desktopSearchInput.value = mobileSearchInput.value;
  }
  if (mobileLastUpdatedSelect && desktopLastUpdatedSelect) {
    desktopLastUpdatedSelect.value = mobileLastUpdatedSelect.value;
  }
  applyFilter();
}

/**
 * Counts rinks per type, using the city's exact labels. The labels are sorted for display:
 * localeCompare keeps lowercase labels next to capitalized ones and handles French accents.
 */
function countTypes(allRinks: readonly Rink[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  allRinks.forEach((rink) => {
    counts.set(rink.type, (counts.get(rink.type) ?? 0) + 1);
  });
  const currentLang = getCurrentLanguage();
  return new Map([...counts].sort(([a], [b]) => a.localeCompare(b, currentLang)));
}

/**
 * Shows new rinks: the first ones, or changed ones while the page is open. Then the filters, the
 * open popup and the place in the list stay as they are.
 */
function setRinks(newRinks: readonly Rink[]): void {
  const isFirst = !hasRinks;
  const focusedCard = document.activeElement?.closest<HTMLElement>(".rinks-list .rink");
  const focusedRink = focusedCard ? rinks[Number(focusedCard.dataset.rinkIndex)] : undefined;
  const scrollers = Array.from(document.querySelectorAll(".rinks-list-container"));
  const scrollPositions = scrollers.map((scroller) => scroller.scrollTop);

  rinks = newRinks;
  hasRinks = true;
  fuse = createSearchIndex(rinks);

  const oldTypeCounts = typeCounts;
  typeCounts = countTypes(rinks);
  if (JSON.stringify([...typeCounts]) !== JSON.stringify([...oldTypeCounts])) {
    // The first time, the link's types are still waiting for their checkboxes
    const selectedTypes = isFirst
      ? filtersFromQuery(window.location.search).selectedTypes
      : getSelectedTypes();
    populateTypeCheckboxes("type-filter", "type-checkbox-", selectedTypes, applyFilter);
    populateTypeCheckboxes(
      "mobile-type-filter",
      "mobile-type-checkbox-",
      selectedTypes,
      syncFiltersFromMobile
    );
  }
  const openCount = document.getElementById("mobile-open-count");
  if (openCount) {
    openCount.textContent = ` (${rinks.filter((rink) => rink.isOpen).length})`;
  }

  render({ keepPopup: true });

  scrollers.forEach((scroller, index) => (scroller.scrollTop = scrollPositions[index] ?? 0));
  if (focusedRink) {
    const newIndex = rinks.findIndex(
      ({ name, type, address }) =>
        name === focusedRink.name && type === focusedRink.type && address === focusedRink.address
    );
    document
      .querySelector<HTMLElement>(`.rink[data-rink-index="${newIndex}"] .rink-name :is(a, button)`)
      ?.focus({ preventScroll: true });
  }
}

/**
 * Sets up the filters and the search, on computers and on phones, with what the link says.
 */
function setUpFilters(): void {
  const urlParams = filtersFromQuery(window.location.search);

  const checkbox = document.getElementById("show-open-only") as HTMLInputElement;
  const multipleRinksCheckbox = document.getElementById("show-multiple-rinks") as HTMLInputElement;
  const searchInput = document.getElementById("search-input") as HTMLInputElement;

  if (checkbox) {
    checkbox.checked = urlParams.showOpenOnly;
    checkbox.addEventListener("change", applyFilter);
  }

  if (multipleRinksCheckbox) {
    multipleRinksCheckbox.checked = urlParams.showMultipleRinks;
    multipleRinksCheckbox.addEventListener("change", applyFilter);
  }

  if (searchInput) {
    searchInput.value = urlParams.searchTerm;
    searchInput.addEventListener("input", handleSearch);
  }

  // Set up last updated filter
  const lastUpdatedSelect = document.getElementById("last-updated-filter") as HTMLSelectElement;
  if (lastUpdatedSelect) {
    lastUpdatedSelect.value = urlParams.lastUpdatedFilter;
    lastUpdatedSelect.addEventListener("change", applyFilter);
  }

  // Set up clear buttons
  document.getElementById("search-clear")?.addEventListener("click", clearSearch);
  document.getElementById("mobile-search-clear")?.addEventListener("click", clearSearch);

  // Set up mobile filter controls to sync with desktop
  for (const id of [
    "mobile-show-open-only",
    "mobile-show-multiple-rinks",
    "mobile-last-updated-filter",
  ]) {
    document.getElementById(id)?.addEventListener("change", syncFiltersFromMobile);
  }

  const mobileSearchInput = document.getElementById("mobile-search-input") as HTMLInputElement;
  if (mobileSearchInput) {
    mobileSearchInput.value = urlParams.searchTerm;
    mobileSearchInput.addEventListener("input", () => {
      updateClearButton(); // Update clear button immediately when typing
      setMobileListOpen(true);
      handleSearch();
    });
    // The results are in the list, so searching opens it
    mobileSearchInput.addEventListener("click", () => setMobileListOpen(true));
    mobileSearchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        mobileSearchInput.blur(); // Hides the phone's keyboard, which covers the results
      }
    });
  }

  syncFiltersToMobile();
  updateMaintenanceMenus();
  updateClearButton();

  // Handle browser back/forward navigation
  window.addEventListener("popstate", () => {
    const urlParams = filtersFromQuery(window.location.search);
    if (checkbox) {
      checkbox.checked = urlParams.showOpenOnly;
    }
    if (multipleRinksCheckbox) {
      multipleRinksCheckbox.checked = urlParams.showMultipleRinks;
    }
    if (lastUpdatedSelect) {
      lastUpdatedSelect.value = urlParams.lastUpdatedFilter;
    }
    // Update type checkboxes
    const typeCheckboxesContainer = document.getElementById("type-filter");
    if (typeCheckboxesContainer) {
      const checkboxes = Array.from(
        typeCheckboxesContainer.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
      );
      checkboxes.forEach((cb) => {
        cb.checked = urlParams.selectedTypes.includes(cb.value);
      });
    }
    if (searchInput) {
      searchInput.value = urlParams.searchTerm;
    }
    if (mobileSearchInput) {
      mobileSearchInput.value = urlParams.searchTerm;
    }
    updateClearButton();
    applyFilter();
  });
}

/**
 * Gets the height of what shows of the mobile list sheet while it is closed: the warning, if there
 * is one, and the header. It is 0 on computers.
 */
function getPeekHeight(): number {
  const header = document.getElementById("mobile-list-header");
  const warnings = document.getElementById("mobile-data-warnings");
  // The header is hidden while there are no rinks
  const last = header && header.offsetHeight > 0 ? header : warnings;
  return last ? last.offsetTop + last.offsetHeight : 0;
}

/**
 * Tells the styles about getPeekHeight, since the map ends above it.
 */
function updatePeekHeight(): void {
  const height = getPeekHeight();
  const { style } = document.documentElement;
  if (height > 0) {
    style.setProperty("--peek-height", `${height}px`);
  } else {
    style.removeProperty("--peek-height");
  }
}

/**
 * Sets up the rinks list, and on phones the sheet that it is in.
 */
function setUpList(): void {
  // Zoom to a rink when it is clicked in the desktop or mobile list
  document.querySelectorAll(".rinks-list").forEach((list) => {
    list.addEventListener("click", handleRinksListClick);
  });

  // Set up the mobile list sheet
  const mobileList = document.getElementById("mobile-list");
  const mobileListSheet = document.getElementById("mobile-list-sheet");
  if (mobileListSheet) {
    // The whole header is a button, not just the arrow in it
    for (const id of ["mobile-list-header", "mobile-data-warnings"]) {
      document
        .getElementById(id)
        ?.addEventListener("click", () => setMobileListOpen(!isMobileListOpen()));
    }
    makeSheetDraggable({
      sheet: mobileListSheet,
      isOpen: isMobileListOpen,
      setOpen: setMobileListOpen,
      getPeekHeight,
    });
  }
  mobileList?.addEventListener("click", (e) => {
    // Tapping the map above the open sheet closes it
    if (e.target === mobileList) {
      setMobileListOpen(false);
    }
  });
  document.addEventListener(
    "keydown",
    (e) => {
      // Escape first closes what is open over the sheet. This runs before that (capture).
      if (e.key === "Escape" && !document.querySelector(".about-overlay.open, .chip-menu[open]")) {
        setMobileListOpen(false);
      }
    },
    { capture: true }
  );
  window.addEventListener("resize", updatePeekHeight); // The warning can wrap differently
  MOBILE_QUERY.addEventListener("change", () => {
    setMobileListOpen(false);
    renderList();
    setSelectedLocation(selectedLocationKey); // May have changed since the list's HTML was made
    map?.setOptions(getMapControls());
  });
}

/**
 * Initializes the application. The map doesn't wait for the rinks, nor the rinks for the map, so each
 * works without the other.
 */
function init(): void {
  // Ask now, so that the answer may be ready by the time the map is
  const initialLocation = requestUserLocation();

  setUpFilters();
  setUpList();
  const firstRinks = new Promise<void>((resolve) => {
    followRinks({
      onRinks: (rinksByLanguage) => {
        setRinks(rinksByLanguage[getCurrentLanguage()]);
        resolve();
      },
      onFreshness: (freshness) => {
        showFreshness(freshness, getT());
        updatePeekHeight();
      },
    });
  });

  // Initialize map when Google Maps is ready
  const startMap = (): void => {
    initMap();
    void Promise.all([initialLocation, firstRinks]).then(([location]) =>
      showNeighborhood(location)
    );

    const locateButton = document.getElementById("locate-button");
    if (locateButton && canRequestUserLocation()) {
      locateButton.hidden = false;
      locateButton.addEventListener("click", () => void handleLocateClick(locateButton));
    }
  };
  if (typeof google !== "undefined" && google.maps) {
    startMap();
  } else {
    // Google Maps may never load, for example if it is blocked
    window.addEventListener("load", () => {
      if (typeof google !== "undefined" && google.maps) {
        startMap();
      }
    });
  }
}

// Start initialization when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
