import Fuse from "fuse.js";
import { getClientTranslations, getCurrentLanguage } from "./translations.js";
import { flyTo } from "./flyTo.js";
import { shiftByPixels } from "./mapGeometry.js";
import { makeSheetDraggable } from "./sheetDrag.js";
import {
  canRequestUserLocation,
  distanceKm,
  getViewAroundUser,
  requestUserLocation,
  showUserLocation,
  type LocationFailure,
} from "./userLocation.js";

// Client-side type definitions (can't import from server-side types)
interface Rink {
  readonly type: string;
  readonly iceStatus: string;
  readonly lastUpdatedRaw: string;
  readonly lastUpdated: string | null; // ISO date string
  readonly isOpen: boolean;
  readonly name: string;
  readonly hyperlink: string;
  readonly address: string;
  readonly lat?: number;
  readonly lng?: number;
}

interface RinksResponse {
  readonly rinks: {
    readonly en: readonly Rink[];
    readonly fr: readonly Rink[];
  };
}

interface MarkerWithData extends google.maps.Marker {
  rinkData: Rink[];
  filteredRinkData: Rink[]; // Rinks that match current filters
  locationKey: string;
  isOpen: boolean; // Whether any of the location's rinks is open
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

let markers: MarkerWithData[] = [];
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
let searchTimeout: ReturnType<typeof setTimeout> | null = null;
let fuse: Fuse<Rink> | null = null;
let allTypes: readonly string[] = [];
// Total rinks per type label in the current language; fixed, not affected by other filters
let typeCounts: ReadonlyMap<string, number> = new Map();
// Map for fast rink lookup: key is "name|address|type"
const rinkIndexMap = new Map<string, number>();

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
    map.addListener("zoom_changed", updateMarkerIcons);
    for (const eventName of ["pointerdown", "wheel", "keydown"]) {
      map.getDiv().addEventListener(eventName, () => (isMapInUse = true), {
        capture: true,
        once: true,
        passive: true,
      });
    }
  }

  // Render everything (filters rinks and creates markers)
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
  const closest = markers
    .flatMap((marker) => marker.getPosition()?.toJSON() ?? [])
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
 * Gets the key identifying a rink's location, or null if the rink has no coordinates.
 */
function getLocationKey(rink: Rink): string | null {
  if (rink.lat === undefined || rink.lng === undefined) {
    return null;
  }
  return `${rink.lat.toFixed(6)},${rink.lng.toFixed(6)}`;
}

/**
 * Removes the differences that shouldn't matter in a search: "Parc François-Perrault" becomes "parc
 * francois perrault". Every character stays in its place, so matches can be highlighted.
 */
function simplifyForSearch(text: string): string {
  return text
    .normalize()
    .replace(/[^ -~]/g, (character) => character.normalize("NFD").charAt(0)) // Drops accents
    .replace(/’/g, "'") // Phones type curly apostrophes
    .replace(/[-–]/g, " ")
    .toLowerCase();
}

/**
 * Escapes text from the city's data for use in HTML.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// The city's times are Montreal times, so "today" means today in Montreal
const MONTREAL_TIME_ZONE = "America/Toronto";

/**
 * Formats when a rink was last updated: "today 10:06 a.m.", "yesterday 4:12 p.m." or "Apr 14",
 * with the year added when it isn't this year. Falls back to the city's own text.
 */
function formatUpdated(rink: Rink): string {
  if (!rink.lastUpdated) {
    return rink.lastUpdatedRaw;
  }
  const date = new Date(rink.lastUpdated);
  if (Number.isNaN(date.getTime())) {
    return rink.lastUpdatedRaw;
  }

  const t = getT();
  const dayKey = (d: Date): string =>
    new Intl.DateTimeFormat("en-CA", { timeZone: MONTREAL_TIME_ZONE }).format(d);
  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const time = new Intl.DateTimeFormat(t.locale, {
    timeZone: MONTREAL_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);

  if (dayKey(date) === dayKey(now)) {
    return `${t.today} ${time}`;
  }
  if (dayKey(date) === dayKey(yesterday)) {
    return `${t.yesterday} ${time}`;
  }
  const sameYear = dayKey(date).slice(0, 4) === dayKey(now).slice(0, 4);
  return new Intl.DateTimeFormat(t.locale, {
    timeZone: MONTREAL_TIME_ZONE,
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  }).format(date);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Formats when a rink was last updated as a time element showing formatUpdated's short form. A
 * mouse shows the full date and time on hover, and a tap swaps it in (see home.ts).
 */
function updatedTimeHtml(rink: Rink, capitalizeFirst: boolean): string {
  const short = capitalizeFirst ? capitalize(formatUpdated(rink)) : formatUpdated(rink);
  const date = rink.lastUpdated ? new Date(rink.lastUpdated) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return escapeHtml(short);
  }
  const full = new Intl.DateTimeFormat(getT().locale, {
    timeZone: MONTREAL_TIME_ZONE,
    dateStyle: "long",
    timeStyle: "short",
  }).format(date);
  return `<time class="updated-time" datetime="${date.toISOString()}" title="${escapeHtml(full)}" data-short="${escapeHtml(short)}" data-full="${escapeHtml(full)}">${escapeHtml(short)}</time>`;
}

function statusPill(rink: Rink): string {
  const t = getT();
  return rink.isOpen
    ? `<span class="status-pill open">${t.statusOpen}</span>`
    : `<span class="status-pill closed">${t.statusClosed}</span>`;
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
        ${statusPill(rink)}
      </div>
      <p class="rink-type">${highlightText(rink.type, searchTerm)}</p>
      <p class="rink-meta">${highlightText(rink.address, searchTerm)} · ${updatedTimeHtml(rink, true)}</p>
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
    .map((rink) => `<li><span>${escapeHtml(rink.type)}</span>${statusPill(rink)}</li>`)
    .join("");
  const directionsUrl =
    firstRink.lat !== undefined && firstRink.lng !== undefined
      ? `https://www.google.com/maps/dir/?api=1&destination=${firstRink.lat},${firstRink.lng}`
      : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(firstRink.address)}`;

  const content = `
    <div class="rink-popup">
      <ul>${rows}</ul>
      <p class="rink-popup-updated">${t.updated} ${updatedTimeHtml(latest, false)}</p>
      <div class="rink-popup-actions">
        <a class="primary" href="${directionsUrl}" target="_blank" rel="noopener noreferrer">${t.directions}</a>
        <a class="secondary" href="${escapeHtml(firstRink.hyperlink)}" target="_blank" rel="noopener noreferrer">${t.cityPage}<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg></a>
      </div>
    </div>
  `;
  return { header, content };
}

/**
 * Gets the size of a location's puck at a zoom level. Zoomed out, pucks shrink so that crowded
 * areas stay readable, and closed ones shrink a bit more so that open ones stand out.
 */
function getPuckSize(zoom: number, isOpen: boolean): number {
  const level = Math.floor(zoom);
  const size = Math.min(36, Math.max(22, 22 + (level - 11) * 4));
  return isOpen || level >= 14 ? size : size - 4;
}

const puckIconCache = new Map<string, google.maps.Icon>();

/**
 * Gets the marker icon for a location's puck at a zoom level.
 */
function getPuckIcon(zoom: number, isOpen: boolean): google.maps.Icon {
  const size = getPuckSize(zoom, isOpen);
  const key = `${isOpen}|${size}`;
  let icon = puckIconCache.get(key);
  if (!icon) {
    const puck = createHockeyPuckIcon(isOpen ? "#27ae60" : "#a93226", size);
    icon = {
      url: puck.url,
      scaledSize: new google.maps.Size(puck.width, puck.height),
      anchor: new google.maps.Point(puck.anchorX, puck.anchorY),
    };
    puckIconCache.set(key, icon);
  }
  return icon;
}

// Zoom level the markers' icons were last drawn for, rounded down
let markerIconsLevel: number | null = null;

/**
 * Resizes the pucks when the zoom level changes.
 */
function updateMarkerIcons(): void {
  const zoom = map?.getZoom();
  if (zoom === undefined || Math.floor(zoom) === markerIconsLevel) {
    return;
  }
  markerIconsLevel = Math.floor(zoom);
  for (const marker of markers) {
    marker.setIcon(getPuckIcon(zoom, marker.isOpen));
  }
}

interface PuckIconResult {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly anchorX: number;
  readonly anchorY: number;
}

/**
 * Creates a hockey puck SVG icon - 3D cylinder view.
 * Uses a "background puck" technique with blur for colored glow.
 * @param color - Color of the glow
 * @param size - Size of the puck
 */
function createHockeyPuckIcon(color: string, size: number): PuckIconResult {
  const radius = size / 2 - 4;
  const cx = size / 2;
  const puckHeight = radius * 0.6; // Height of the cylinder side
  const topY = size / 2 - 2; // Top ellipse center
  const ry = radius * 0.45; // Ellipse y-radius (perspective)
  const bottomY = topY + puckHeight; // Bottom ellipse center
  const glowSize = Math.max(2, size / 14); // Glow thickness

  // Inner puck is slightly smaller
  const innerRadius = radius - glowSize * 0.5;
  const innerRy = ry - glowSize * 0.25;
  const innerHeight = puckHeight - glowSize * 0.2;

  const svgWidth = size + glowSize * 2;
  const svgHeight = size + puckHeight + glowSize * 2;

  // Create SVG with 3D hockey puck appearance. Each icon is its own image, so IDs can't clash.
  const svg = `
    <svg width="${svgWidth}" height="${svgHeight}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="side-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" style="stop-color:#3a3a3a;stop-opacity:1" />
          <stop offset="100%" style="stop-color:#1a1a1a;stop-opacity:1" />
        </linearGradient>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="${glowSize * 0.6}" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
          </feMerge>
        </filter>
      </defs>

      <!-- OUTER (colored) puck with blur - creates the glow -->
      <g filter="url(#glow)">
        <rect x="${cx - radius + glowSize}" y="${topY + glowSize}" width="${radius * 2}" height="${puckHeight}" fill="${color}"/>
        <ellipse cx="${cx + glowSize}" cy="${bottomY + glowSize}" rx="${radius}" ry="${ry}" fill="${color}"/>
        <ellipse cx="${cx + glowSize}" cy="${topY + glowSize}" rx="${radius}" ry="${ry}" fill="${color}"/>
      </g>

      <!-- INNER (dark) puck - on top -->
      <rect x="${cx - innerRadius + glowSize}" y="${topY + glowSize}" width="${innerRadius * 2}" height="${innerHeight}" fill="url(#side-gradient)"/>
      <ellipse cx="${cx + glowSize}" cy="${topY + innerHeight + glowSize}" rx="${innerRadius}" ry="${innerRy}" fill="#1a1a1a"/>
      <ellipse cx="${cx + glowSize}" cy="${topY + glowSize}" rx="${innerRadius}" ry="${innerRy}" fill="#2a2a2a"/>
      
      <!-- Shine - tapered arc following near edge of ellipse, ~150 degrees -->
      <path d="M ${cx - innerRadius * 0.96 + glowSize},${topY + innerRy * 0.26 + glowSize} 
               A ${innerRadius},${innerRy} 0 0,0 ${cx + innerRadius * 0.96 + glowSize},${topY + innerRy * 0.26 + glowSize}
               A ${innerRadius * 0.85},${innerRy * 0.75} 0 0,1 ${cx - innerRadius * 0.96 + glowSize},${topY + innerRy * 0.26 + glowSize}
               Z" 
            fill="rgba(255,255,255,0.45)"/>
    </svg>
  `;

  return {
    url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
    width: svgWidth,
    height: svgHeight,
    anchorX: svgWidth / 2,
    anchorY: topY + glowSize, // Anchor at top of puck
  };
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
 * Opens the info window for a marker, closing any that are already open.
 */
function openInfoWindow(marker: MarkerWithData): void {
  infoWindows.forEach((iw) => iw.close());

  const { header, content } = createInfoWindowContent(marker.filteredRinkData);
  const isMobile = MOBILE_QUERY.matches;
  const infoWindow = new google.maps.InfoWindow({
    headerContent: header,
    content,
    maxWidth: 320,
    disableAutoPan: isMobile, // Google would pan it to the top of the map, under our search bar
  });
  infoWindow.addListener("closeclick", () => setSelectedLocation(null));
  if (isMobile) {
    infoWindow.addListener("domready", () =>
      window.requestAnimationFrame(() => panToPopup(header))
    );
  }
  infoWindow.open(map, marker);

  // Store reference to close later
  infoWindows = [infoWindow];
  shownLocationKey = marker.locationKey;
  setSelectedLocation(marker.locationKey);
}

/**
 * Flies the map to a rink and opens its info window.
 */
function focusRink(rink: Rink): void {
  const locationKey = getLocationKey(rink);
  if (locationKey !== null && rink.lat !== undefined && rink.lng !== undefined) {
    focusLocation(locationKey, { lat: rink.lat, lng: rink.lng });
  }
}

/**
 * Flies the map to a location and opens its info window, whether it was clicked in the list or
 * on the map.
 */
function focusLocation(locationKey: string, position: google.maps.LatLngLiteral): void {
  if (!map) {
    return;
  }

  isMapInUse = true;
  const currentZoom = map.getZoom() ?? 0;
  const openRinkInfoWindow = (): void => {
    // Look the marker up now, since filtering recreates all markers
    const marker = markers.find((m) => m.locationKey === locationKey);
    if (marker) {
      openInfoWindow(marker);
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
 * Renders markers from filtered rinks, grouping by location.
 */
function renderMarkers(filteredRinks: readonly FilteredRink[]): void {
  if (!map) {
    return;
  }

  // Clear existing markers
  markers.forEach((marker) => marker.setMap(null));
  markers = [];
  infoWindows = [];
  const zoom = map.getZoom() ?? 0;

  // Filter out rinks without coordinates
  const geocodedFilteredRinks = filteredRinks.filter(
    ({ rink }) => rink.lat !== undefined && rink.lng !== undefined
  );

  if (geocodedFilteredRinks.length === 0) {
    return;
  }

  // Group filtered rinks by location (lat, lng)
  const locationGroups = new Map<string, Rink[]>();
  for (const { rink } of geocodedFilteredRinks) {
    if (rink.lat !== undefined && rink.lng !== undefined) {
      const locationKey = `${rink.lat.toFixed(6)},${rink.lng.toFixed(6)}`;
      const existing = locationGroups.get(locationKey);
      if (existing) {
        existing.push(rink);
      } else {
        locationGroups.set(locationKey, [rink]);
      }
    }
  }

  // Create one marker per location
  for (const [locationKey, rinksAtLocation] of locationGroups) {
    const firstRink = rinksAtLocation[0];
    if (!firstRink || firstRink.lat === undefined || firstRink.lng === undefined) {
      continue;
    }

    // Green if any rink is open, red if all are closed
    const isOpen = rinksAtLocation.some((r) => r.isOpen);

    // Create title with all rink names
    const title =
      rinksAtLocation.length > 1
        ? `${rinksAtLocation.length} rinks: ${rinksAtLocation.map((r) => r.name).join(", ")}`
        : firstRink.name;

    const position = { lat: firstRink.lat, lng: firstRink.lng };
    const marker = new google.maps.Marker({
      position,
      map,
      title,
      icon: getPuckIcon(zoom, isOpen),
      zIndex: isOpen ? 2 : 1, // Open rinks on top
      optimized: true, // Use optimized rendering for better performance
    }) as MarkerWithData;

    // Store all rinks at this location
    marker.rinkData = rinksAtLocation;
    marker.filteredRinkData = rinksAtLocation; // All rinks in marker are already filtered
    marker.locationKey = locationKey;
    marker.isOpen = isOpen;

    // Fly to the location, then open its info window
    marker.addListener("click", () => focusLocation(locationKey, position));

    markers.push(marker);
  }
  markerIconsLevel = Math.floor(zoom);
}

/**
 * Escapes a text for HTML and highlights every occurrence of the search term in it. This doesn't use
 * Fuse.js's match positions, which include stray letters around the actual match.
 */
function highlightText(originalText: string, searchTerm: string): string {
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
 * Updates URL query parameters with current filter state.
 */
function updateUrlParams(
  showOpenOnly: boolean,
  showMultipleRinks: boolean,
  selectedTypes: readonly string[],
  searchTerm: string,
  lastUpdatedFilter: LastUpdatedFilter
): void {
  const params = new URLSearchParams();

  if (showOpenOnly) {
    params.set("open", "true");
  }

  if (showMultipleRinks) {
    params.set("multiple", "true");
  }

  if (selectedTypes.length > 0 && selectedTypes.length < allTypes.length) {
    params.set("types", selectedTypes.join(","));
  }

  if (searchTerm) {
    params.set("search", searchTerm);
  }

  if (lastUpdatedFilter !== "all") {
    params.set("updated", lastUpdatedFilter);
  }

  const newUrl = params.toString()
    ? `${window.location.pathname}?${params.toString()}`
    : window.location.pathname;

  window.history.replaceState({}, "", newUrl);
}

/**
 * Reads filter state from URL query parameters.
 */
function readUrlParams(): {
  showOpenOnly: boolean;
  showMultipleRinks: boolean;
  selectedTypes: readonly string[];
  searchTerm: string;
  lastUpdatedFilter: LastUpdatedFilter;
} {
  const params = new URLSearchParams(window.location.search);
  const typesParam = params.get("types");
  const selectedTypes = typesParam ? typesParam.split(",").filter((t) => t.trim().length > 0) : [];
  const updatedParam = params.get("updated");
  const lastUpdatedFilter: LastUpdatedFilter =
    updatedParam === "4h" ||
    updatedParam === "12h" ||
    updatedParam === "24h" ||
    updatedParam === "7d"
      ? updatedParam
      : "all";
  return {
    showOpenOnly: params.get("open") === "true",
    showMultipleRinks: params.get("multiple") === "true",
    selectedTypes,
    searchTerm: params.get("search") || "",
    lastUpdatedFilter,
  };
}

type LastUpdatedFilter = "all" | "4h" | "12h" | "24h" | "7d";

interface FilterState {
  readonly showOpenOnly: boolean;
  readonly showMultipleRinks: boolean;
  readonly selectedTypes: readonly string[];
  readonly searchTerm: string;
  readonly lastUpdatedFilter: LastUpdatedFilter;
}

interface FilteredRink {
  readonly rink: Rink;
  readonly index: number;
  readonly searchScore: number;
}

/**
 * Checks if a rink's lastUpdated date is within the specified time window.
 */
function isWithinTimeWindow(lastUpdatedIso: string, filter: LastUpdatedFilter): boolean {
  if (filter === "all") {
    return true;
  }

  const rinkDate = new Date(lastUpdatedIso);
  const now = new Date();
  const diffMs = now.getTime() - rinkDate.getTime();

  switch (filter) {
    case "4h":
      return diffMs <= 4 * 60 * 60 * 1000;
    case "12h":
      return diffMs <= 12 * 60 * 60 * 1000;
    case "24h":
      return diffMs <= 24 * 60 * 60 * 1000;
    case "7d":
      return diffMs <= 7 * 24 * 60 * 60 * 1000;
    default:
      return true;
  }
}

/**
 * Pure function: Filters rinks based on filter state.
 * Returns filtered rinks with search scores and results.
 */
function filterRinks(
  allRinks: readonly Rink[],
  filterState: FilterState,
  fuseInstance: Fuse<Rink> | null
): readonly FilteredRink[] {
  const { showOpenOnly, selectedTypes, searchTerm, lastUpdatedFilter } = filterState;

  // Step 1: Apply search filter
  let matchedRinks: Set<number> = new Set();
  let rinkScores: Map<number, number> = new Map();

  if (searchTerm && fuseInstance) {
    for (const { refIndex, score } of fuseInstance.search(simplifyForSearch(searchTerm))) {
      matchedRinks.add(refIndex);
      rinkScores.set(refIndex, score ?? 1);
    }
  } else {
    // If no search term, all rinks match
    allRinks.forEach((_rink, index) => {
      matchedRinks.add(index);
      rinkScores.set(index, 0);
    });
  }

  // Step 2: Apply all filters
  const filtered: FilteredRink[] = [];

  allRinks.forEach((rink, index) => {
    // Check if rink matches search
    if (!matchedRinks.has(index)) {
      return;
    }

    // Check type filter
    if (selectedTypes.length > 0 && !selectedTypes.includes(rink.type)) {
      return;
    }

    // Check open filter
    if (showOpenOnly && !rink.isOpen) {
      return;
    }

    // Check last updated filter
    if (rink.lastUpdated && !isWithinTimeWindow(rink.lastUpdated, lastUpdatedFilter)) {
      return;
    }

    // Rink passes all filters
    filtered.push({
      rink,
      index,
      searchScore: rinkScores.get(index) ?? 1,
    });
  });

  // Step 3: Sort by search relevance (lower is better), then open rinks first, then the most
  // recently updated, then by index for stable sorting
  filtered.sort((a, b) => {
    if (a.searchScore !== b.searchScore) {
      return a.searchScore - b.searchScore;
    }
    if (a.rink.isOpen !== b.rink.isOpen) {
      return a.rink.isOpen ? -1 : 1;
    }
    const aUpdated = a.rink.lastUpdated ?? "";
    const bUpdated = b.rink.lastUpdated ?? "";
    if (aUpdated !== bUpdated) {
      return aUpdated > bUpdated ? -1 : 1;
    }
    return a.index - b.index;
  });

  return filtered;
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
 * Gets current filter state from the DOM.
 */
function getFilterState(): FilterState | null {
  const checkbox = document.getElementById("show-open-only") as HTMLInputElement;
  const multipleRinksCheckbox = document.getElementById("show-multiple-rinks") as HTMLInputElement;
  const searchInput = document.getElementById("search-input") as HTMLInputElement;
  const mobileSearchInput = document.getElementById("mobile-search-input") as HTMLInputElement;
  const typeCheckboxesContainer = document.getElementById("type-filter");
  const lastUpdatedSelect = document.getElementById("last-updated-filter") as HTMLSelectElement;

  if (!checkbox || !multipleRinksCheckbox || !typeCheckboxesContainer || rinks.length === 0) {
    return null;
  }

  // Get selected types from checkboxes
  const selectedTypes = Array.from(
    typeCheckboxesContainer.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')
  ).map((cb) => cb.value);

  const lastUpdatedFilter = (lastUpdatedSelect?.value || "all") as LastUpdatedFilter;

  // Read search term from mobile input if it exists and has a value, otherwise use desktop input
  const searchTerm = mobileSearchInput?.value.trim() || searchInput?.value.trim() || "";

  return {
    showOpenOnly: checkbox.checked,
    showMultipleRinks: multipleRinksCheckbox.checked,
    selectedTypes,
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
  allTypes.forEach((type) => {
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
    count.textContent = ` (${typeCounts.get(type) ?? 0})`;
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
 * Updates the line above each list: "222 rinks · 3 open", or "3 of 222 rinks" when filtered.
 */
function updateResultsSummaries(filteredRinks: readonly FilteredRink[]): void {
  const t = getT();
  const total = rinks.length;
  const shown = filteredRinks.length;
  let html: string;
  if (shown === total) {
    const openCount = rinks.filter((rink) => rink.isOpen).length;
    const openText = (openCount === 1 ? t.openCountOne : t.openCountOther).replace(
      "{n}",
      String(openCount)
    );
    html = `${t.rinksCount.replace("{n}", `<strong>${total}</strong>`)} · <span class="open-count">${openText}</span>`;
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
 * Renders the entire page: filters rinks and updates both list and markers.
 */
function render(): void {
  const filterState = getFilterState();
  if (!filterState) {
    return;
  }

  syncFiltersToMobile();
  updateTypeFilterSummaries();
  updateMaintenanceMenus();

  // Update URL with current filter state
  updateUrlParams(
    filterState.showOpenOnly,
    filterState.showMultipleRinks,
    filterState.selectedTypes,
    filterState.searchTerm,
    filterState.lastUpdatedFilter
  );

  // Step 1: Filter rinks (pure function)
  let filteredRinks = filterRinks(rinks, filterState, fuse);

  // Step 2: Apply "show multiple rinks" filter
  if (filterState.showMultipleRinks) {
    // Group filtered rinks by location to count how many are at each location
    const locationGroups = new Map<string, FilteredRink[]>();
    for (const filteredRink of filteredRinks) {
      const { rink } = filteredRink;
      if (rink.lat !== undefined && rink.lng !== undefined) {
        const locationKey = `${rink.lat.toFixed(6)},${rink.lng.toFixed(6)}`;
        const existing = locationGroups.get(locationKey);
        if (existing) {
          existing.push(filteredRink);
        } else {
          locationGroups.set(locationKey, [filteredRink]);
        }
      }
    }

    // Only keep rinks at locations with multiple rinks
    filteredRinks = filteredRinks.filter(({ rink }) => {
      if (rink.lat === undefined || rink.lng === undefined) {
        return false;
      }
      const locationKey = `${rink.lat.toFixed(6)},${rink.lng.toFixed(6)}`;
      const group = locationGroups.get(locationKey);
      return group !== undefined && group.length > 1;
    });
  }

  // Step 3: Render rinks list
  const rinksListHtml =
    filteredRinks.length > 0
      ? generateRinksListHtml(filteredRinks, filterState.searchTerm)
      : generateNoMatchesHtml(filterState.searchTerm);

  // Update desktop list
  const rinksListContainer = document.querySelector(".rinks-list");
  if (rinksListContainer) {
    rinksListContainer.innerHTML = rinksListHtml;
  }

  // Update mobile list
  const mobileRinksListContainer = document.getElementById("mobile-rinks-list");
  if (mobileRinksListContainer) {
    mobileRinksListContainer.innerHTML = rinksListHtml;
  }

  updateResultsSummaries(filteredRinks);

  // Step 4: Render markers (only if map is ready)
  if (map) {
    renderMarkers(filteredRinks);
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
  if (isOpen === isMobileListOpen()) {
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
 * Initializes the application by fetching rinks data and setting up the map.
 */
async function init(): Promise<void> {
  try {
    // Ask now, so that the answer may be ready by the time the map is
    const initialLocation = requestUserLocation();

    // Fetch rinks data from API
    const response = await fetch("/api/rinks");
    if (!response.ok) {
      throw new Error(`Failed to fetch rinks: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as RinksResponse;
    const currentLang = getCurrentLanguage();
    rinks = data.rinks[currentLang] ?? data.rinks.en;

    // Count rinks per type, using the city's exact labels, and sort the labels for display.
    // localeCompare keeps lowercase labels next to capitalized ones and handles French accents.
    const counts = new Map<string, number>();
    rinks.forEach((rink) => {
      counts.set(rink.type, (counts.get(rink.type) ?? 0) + 1);
    });
    typeCounts = counts;
    allTypes = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, currentLang));

    // Build index map for fast rink lookups (O(1) instead of O(n))
    rinkIndexMap.clear();
    rinks.forEach((rink, index) => {
      const key = `${rink.name}|${rink.address}|${rink.type}`;
      rinkIndexMap.set(key, index);
    });

    // Initialize Fuse.js for fuzzy search
    const searchableRinks = rinks.map((rink) => ({
      ...rink,
      name: simplifyForSearch(rink.name),
      address: simplifyForSearch(rink.address),
      type: simplifyForSearch(rink.type),
      iceStatus: simplifyForSearch(rink.iceStatus),
    }));
    fuse = new Fuse(searchableRinks, {
      keys: ["name", "address", "type", "iceStatus"],
      threshold: 0.1, // 0.0 = perfect match, 1.0 = match anything
      ignoreLocation: true, // Otherwise only words near the start of a text are found
      ignoreFieldNorm: true, // Shorter names aren't better matches, so open rinks come first
    });

    // Update geocoded count in stats
    const geocodedCountElement = document.getElementById("geocoded-count");
    if (geocodedCountElement) {
      geocodedCountElement.textContent = rinks.length.toString();
    }

    // Read filter state from URL
    const urlParams = readUrlParams();

    // Populate the rinks list immediately (before map is ready)
    applyFilter();

    // Populate type filter checkboxes
    populateTypeCheckboxes("type-filter", "type-checkbox-", urlParams.selectedTypes, applyFilter);

    // Set up other filter controls
    const checkbox = document.getElementById("show-open-only") as HTMLInputElement;
    const multipleRinksCheckbox = document.getElementById(
      "show-multiple-rinks"
    ) as HTMLInputElement;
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

    // Set up clear button
    const clearButton = document.getElementById("search-clear");
    if (clearButton) {
      clearButton.addEventListener("click", clearSearch);
      updateClearButton();
    }

    // Zoom to a rink when it is clicked in the desktop or mobile list
    document.querySelectorAll(".rinks-list").forEach((list) => {
      list.addEventListener("click", handleRinksListClick);
    });

    // Set up the mobile list sheet
    const mobileList = document.getElementById("mobile-list");
    const mobileListSheet = document.getElementById("mobile-list-sheet");
    const mobileListHeader = document.getElementById("mobile-list-header");
    if (mobileListSheet && mobileListHeader) {
      // The whole header is a button, not just the arrow in it
      mobileListHeader.addEventListener("click", () => setMobileListOpen(!isMobileListOpen()));
      makeSheetDraggable({
        sheet: mobileListSheet,
        isOpen: isMobileListOpen,
        setOpen: setMobileListOpen,
        getPeekHeight: () => mobileListHeader.offsetTop + mobileListHeader.offsetHeight,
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
        if (
          e.key === "Escape" &&
          !document.querySelector(".about-overlay.open, .chip-menu[open]")
        ) {
          setMobileListOpen(false);
        }
      },
      { capture: true }
    );
    MOBILE_QUERY.addEventListener("change", () => {
      setMobileListOpen(false);
      map?.setOptions(getMapControls());
    });

    const openCount = document.getElementById("mobile-open-count");
    if (openCount) {
      openCount.textContent = ` (${rinks.filter((rink) => rink.isOpen).length})`;
    }

    // Set up mobile filter controls to sync with desktop
    const mobileCheckbox = document.getElementById("mobile-show-open-only") as HTMLInputElement;
    const mobileMultipleCheckbox = document.getElementById(
      "mobile-show-multiple-rinks"
    ) as HTMLInputElement;
    const mobileSearchInput = document.getElementById("mobile-search-input") as HTMLInputElement;
    const mobileSearchClear = document.getElementById("mobile-search-clear");

    if (mobileCheckbox) {
      mobileCheckbox.addEventListener("change", () => {
        syncFiltersFromMobile();
      });
    }

    if (mobileMultipleCheckbox) {
      mobileMultipleCheckbox.addEventListener("change", () => {
        syncFiltersFromMobile();
      });
    }

    // Populate mobile type filter checkboxes
    populateTypeCheckboxes(
      "mobile-type-filter",
      "mobile-type-checkbox-",
      urlParams.selectedTypes,
      syncFiltersFromMobile
    );
    // The first render ran before the checkboxes existed, so show any types selected in the URL
    updateTypeFilterSummaries();

    if (mobileSearchInput) {
      mobileSearchInput.value = urlParams.searchTerm;
      updateClearButton();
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

    const mobileLastUpdatedSelect = document.getElementById(
      "mobile-last-updated-filter"
    ) as HTMLSelectElement;
    if (mobileLastUpdatedSelect) {
      mobileLastUpdatedSelect.value = urlParams.lastUpdatedFilter;
      mobileLastUpdatedSelect.addEventListener("change", () => {
        syncFiltersFromMobile();
      });
    }
    // Both selects now hold the URL's value; show it on the maintenance chips
    updateMaintenanceMenus();

    if (mobileSearchClear) {
      mobileSearchClear.addEventListener("click", clearSearch);
    }

    // Handle browser back/forward navigation
    window.addEventListener("popstate", () => {
      const urlParams = readUrlParams();
      if (checkbox) {
        checkbox.checked = urlParams.showOpenOnly;
      }
      if (multipleRinksCheckbox) {
        multipleRinksCheckbox.checked = urlParams.showMultipleRinks;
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

    // Initialize map when Google Maps is ready
    // Filters will be applied automatically after markers are created
    const startMap = (): void => {
      initMap();
      void initialLocation.then(showNeighborhood);

      const locateButton = document.getElementById("locate-button");
      if (locateButton && canRequestUserLocation()) {
        locateButton.hidden = false;
        locateButton.addEventListener("click", () => void handleLocateClick(locateButton));
      }
    };
    if (typeof google !== "undefined" && google.maps) {
      startMap();
    } else {
      window.addEventListener("load", () => {
        if (typeof google !== "undefined" && google.maps) {
          startMap();
        }
      });
    }
  } catch (error) {
    console.error("Error initializing map:", error);
  }
}

// Start initialization when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    void init();
  });
} else {
  void init();
}
