import { getClientTranslations, getCurrentLanguage } from "./translations.js";
import { flyTo } from "./flyTo.js";
import { distanceKm, isInView, shiftByPixels } from "./mapGeometry.js";
import { createDetailsPanel, type DetailsPanel } from "./detailsPanel.js";
import { createDotLayer, type DotLayer, type DotPlace } from "./dotLayer.js";
import {
  createSearchIndex,
  filterRinks,
  filtersFromQuery,
  filtersToQuery,
  getNearbyPlaces,
  getLocationKey,
  getMainRink,
  groupByLocation,
  NEARBY_PARK_COUNT,
  type FilteredRink,
  type FilterState,
  type LastUpdatedFilter,
  type Rink,
  type SearchIndex,
} from "./rinkFilters.js";
import { showFreshness } from "./freshness.js";
import { followRinks, type Freshness, type RinksByLanguage } from "./liveRinks.js";
import { goToList, goToPark, updateAddress, wasListOpen } from "./parkHistory.js";
import { findPark, getParkInPath, getParkPath, isPlainClick } from "./parkLinks.js";
import { PIN_HEIGHT } from "./rinkMarkers.js";
import {
  hiddenRinksHtml,
  isSingular,
  maintenanceChipText,
  openCountText,
  parkDetailsHtml,
  rinksListHtml,
  statusHtml,
  typeChipText,
} from "./rinkText.js";
import { HALF_OFFSET, makeSheetDraggable } from "./sheetDrag.js";
import {
  canRequestUserLocation,
  getViewAroundUser,
  isUserLocationAllowed,
  requestUserLocation,
  showUserLocation,
  type UserLocation,
  type LocationFailure,
} from "./userLocation.js";
import { countPage } from "./visits.js";

/** A place on the map with its rinks */
interface RinkLocation extends DotPlace {
  readonly key: string; // From getLocationKey
  readonly rinks: readonly Rink[];
}

/** What the map shows */
interface View {
  readonly center: google.maps.LatLngLiteral;
  readonly zoom: number;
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

// How far a source's rinks have to be off screen, in pixels, before the warning about them goes away. The
// warning itself makes the map shorter on phones, so without this, it could come and go forever.
const OFF_SCREEN_MARGIN = 150;

// Where a phone's list can be, from high to low
const LIST_STOPS = ["full", "half", "closed"] as const;
type ListStop = (typeof LIST_STOPS)[number];

// Every location with all its rinks, by key
let allLocations: ReadonlyMap<string, RinkLocation> = new Map();
// The locations of the rinks that match the filters, with only those rinks
let locations: readonly RinkLocation[] = [];
let dotLayer: DotLayer<RinkLocation> | null = null;
let detailsPanel: DetailsPanel | null = null;
// The location whose details are open, which has a pin on the map
let detailsKey: string | null = null;
// Where a phone's list goes back to after a park that was opened from it
let listStopBeforePark: ListStop = "closed";
let map: google.maps.Map | null = null;
let cancelFlight: (() => void) | null = null;
// Whether the visitor has moved the map or picked a rink since it last moved to where they are, so
// it shouldn't move by itself anymore
let isMapInUse = false;
// Where the visitor is shown on the map, which the list's distances are from
let userLocation: google.maps.LatLngLiteral | null = null;
// The location that the browser is looking for, after the visitor asked for it
let pendingLocation: Promise<UserLocation | LocationFailure> | null = null;
let mapMessageTimeout: ReturnType<typeof setTimeout> | null = null;
let rinksByLanguage: RinksByLanguage = { en: [], fr: [] };
let rinks: readonly Rink[] = []; // Those in the page's language
// Whether the rinks have loaded. The city can also have none.
let hasRinks = false;
// How fresh the rinks are, or null if the server hasn't answered yet
let freshness: Freshness | null = null;
let sourcesOnScreen: ReadonlySet<string> = new Set();
let isMapBlocked = false;
// The list as it was last rendered, for when the page changes between its two layouts
let listHtml = "";
let searchTimeout: ReturnType<typeof setTimeout> | null = null;
let searchIndex: SearchIndex | null = null;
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
    map = new google.maps.Map(document.getElementById("map") as HTMLElement, {
      ...getFirstView(),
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
    // Pressing the map also closes a filter's menu (see home.ts), and then it should only do that
    let isClosingMenu = false;
    map
      .getDiv()
      .addEventListener(
        "pointerdown",
        () => (isClosingMenu = document.querySelector(".chip-menu[open]") !== null),
        { capture: true, passive: true }
      );
    dotLayer = createDotLayer(map, words, (location) => {
      if (location) {
        focusLocation(location.key, { shouldFocus: false });
      } else if (!isClosingMenu) {
        closeDetails();
        setListStop("closed");
      }
    });
    map.addListener("idle", updateFreshness); // Once it stops moving
    for (const eventName of ["pointerdown", "wheel", "keydown"]) {
      map.getDiv().addEventListener(eventName, () => (isMapInUse = true), {
        capture: true,
        passive: true,
      });
    }
  }

  // Render everything (filters rinks and shows their dots). A park may already be open.
  render();

  // The visitor may have been located before Google Maps loaded
  if (userLocation) {
    showUserLocation(map, userLocation);
    if (detailsKey === null) {
      flyToNeighborhood(userLocation);
    }
  }
}

/**
 * Gets what the map shows at first: the park whose details are open, or all of Montreal.
 */
function getFirstView(): View {
  const [lat, lng] = detailsKey?.split(",").map(Number) ?? [];
  return lat !== undefined && lng !== undefined
    ? { center: getParkCenter({ lat, lng }, RINK_FOCUS_ZOOM), zoom: RINK_FOCUS_ZOOM }
    : getCityView();
}

/**
 * Gets the view of all of Montreal, centered on the rinks in the part of the map that nothing covers.
 */
function getCityView(): View {
  const zoom = 11;
  // Phones are too narrow for all the rinks, so they show the most that fit, without the West Island
  const middle = MOBILE_QUERY.matches
    ? { lat: 45.55, lng: -73.615 }
    : { lat: 45.557, lng: -73.686 };
  return { center: shiftByPixels(middle, { x: 0, y: -getTopInset() / 2 }, zoom), zoom };
}

/**
 * Remembers where the visitor is, and shows it on the map and how far the rinks are in the list.
 */
function setUserLocation(location: google.maps.LatLngLiteral): void {
  userLocation = location;
  if (map) {
    showUserLocation(map, location);
  }
  keepPlaceInList(render);
}

/**
 * Shows where a visitor who is in Montreal is, and moves the map to them and the rinks around them.
 * It doesn't move if they started using it while the browser was locating them.
 * @param location - Null if they haven't allowed the site to locate them
 */
function showNeighborhood(location: UserLocation | LocationFailure | null): void {
  // They may already have pressed the location button in the meantime
  if (location === null || typeof location === "string" || userLocation) {
    return;
  }
  const { position } = location;
  const isInMontreal = rinks.some(
    ({ lat, lng }) =>
      lat !== undefined &&
      lng !== undefined &&
      distanceKm(position, { lat, lng }) <= MAX_RINK_DISTANCE_KM
  );
  if (!isInMontreal) {
    return;
  }
  setUserLocation(position);
  if (!isMapInUse) {
    flyToNeighborhood(position);
  }
  void location.better.then((better) => better && moveUserLocation(better));
}

/**
 * Updates where the visitor is. The map follows, unless they started using it or are still at about
 * the same place.
 */
function moveUserLocation(position: google.maps.LatLngLiteral): void {
  const hasMoved = !userLocation || distanceKm(userLocation, position) > 0.1;
  setUserLocation(position);
  if (hasMoved && !isMapInUse) {
    flyToNeighborhood(position);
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
    bottomInset: getListStop() === "half" ? map.getDiv().clientHeight - getHalfListTop() : 0,
  });
  cancelFlight?.();
  cancelFlight = flyTo(map, center, zoom);
}

/**
 * Finds the visitor once they press the location button or "Near me", and flies to them, wherever
 * they are, or explains why it can't. A location that is already known is used right away and
 * updated afterwards.
 * @param onFound - Called once it is known where they are, before the map flies there
 * @returns Whether it is known where they are
 */
async function locateUser(onFound?: () => void): Promise<boolean> {
  isMapInUse = true;
  const wasKnown = userLocation !== null;
  if (userLocation) {
    onFound?.();
    flyToNeighborhood(userLocation);
    isMapInUse = false;
  }

  document.body.classList.add("locating");
  pendingLocation ??= requestUserLocation().finally(() => {
    pendingLocation = null;
    document.body.classList.remove("locating");
  });
  const location = await pendingLocation;

  if (typeof location === "string") {
    if (!wasKnown) {
      const t = getT();
      showMapMessage(location === "denied" ? t.locationDenied : t.locationUnavailable);
    }
    return wasKnown;
  }
  if (wasKnown) {
    // The one that is known may be more precise than the rough one, so only replace it at the end
    void location.better.then((better) => moveUserLocation(better ?? location.position));
  } else {
    setUserLocation(location.position);
    onFound?.();
    flyToNeighborhood(location.position);
    isMapInUse = false;
    void location.better.then((better) => better && moveUserLocation(better));
  }
  return true;
}

/** The "Near me" chips, for computers and for phones */
function getNearMeCheckboxes(): readonly HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>(".near-me-chip input"));
}

/**
 * Turns "Near me" on or off, which sorts the list by distance and shows it. It isn't part of the filters, so that
 * a link that someone shares never asks for a location.
 */
async function setNearMe(isOn: boolean): Promise<void> {
  const setChecked = (isChecked: boolean): void =>
    getNearMeCheckboxes().forEach((checkbox) => (checkbox.checked = isChecked));
  const scrollToTop = (): void =>
    document.querySelectorAll(".rinks-list-container").forEach((list) => (list.scrollTop = 0));

  setChecked(isOn);
  closeDetails(); // On phones, the chip is above them, and they cover the rinks nearby
  if (!isOn || userLocation) {
    render();
    scrollToTop();
  }
  if (!isOn) {
    return;
  }
  const wasKnown = userLocation !== null;
  const isKnown = await locateUser(showListHalf);
  if (!isKnown) {
    setChecked(false);
  } else if (!wasKnown) {
    scrollToTop();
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
 * Formats the details of a location. The places near it match the filters, but not the search, which
 * is often how the visitor found this one.
 */
function getDetailsHtml({ key, rinks: rinksThere }: RinkLocation): string {
  const filterState = getFilterState();
  const filteredRinks = filterState
    ? filterRinks(rinks, { ...filterState, searchTerm: "" }, null).map(({ rink }) => rink)
    : rinks;
  return parkDetailsHtml(rinksThere, getT(), {
    userLocation,
    nearby: getNearbyPlaces(rinks, filteredRinks, key, NEARBY_PARK_COUNT),
  });
}

/**
 * Gets the filters as a link's query.
 */
function getQuery(): string {
  const filterState = getFilterState();
  return filterState ? filtersToQuery(filterState, typeCounts.size) : window.location.search;
}

/**
 * Gets the address of what is shown, without the filters: the park whose details are open, or the list.
 */
function getPath(): string {
  const park = detailsKey === null ? undefined : allLocations.get(detailsKey);
  return park ? getParkPath(park.rinks, getT()) : getT().homePath;
}

function getAddress(): string {
  return getPath() + getQuery();
}

/**
 * Makes the page's title and the links to the other language match what is shown.
 */
function updateTitle(): void {
  const t = getT();
  const name = getMainRink(allLocations.get(detailsKey ?? "")?.rinks ?? [])?.name;
  document.title = name === undefined ? t.siteTitle : t.parkTitle.replace("{name}", () => name);
  document.querySelectorAll<HTMLAnchorElement>(".language-link").forEach((link) => {
    const lang = link.dataset.lang === "en" ? "en" : "fr";
    const translations = getClientTranslations(lang);
    const rinksThere = groupByLocation(rinksByLanguage[lang]).get(detailsKey ?? "");
    const path = rinksThere ? getParkPath(rinksThere, translations) : translations.homePath;
    link.setAttribute("href", path);
  });
}

/**
 * Shows what the page's address says, when it opens and after the browser's back or forward button.
 * The filters stay as they are, since they can be changed while a park is open.
 */
function followAddress(): void {
  if (!hasRinks) {
    return; // Does this once there are some
  }
  const address = getParkInPath(window.location.pathname, getT());
  const park = address && findPark(rinks, address);
  if (!park) {
    const wasOpen = detailsKey !== null;
    closeDetails({ isNavigation: false });
    if (wasOpen && MOBILE_QUERY.matches && wasListOpen()) {
      reopenList();
    }
  } else if (park.key !== detailsKey) {
    focusLocation(park.key, { shouldFocus: false, isNavigation: false });
  }
  updateAddress(getAddress());
}

/**
 * Closes the details, if they are open, which shows the list again on computers.
 * @param isNavigation - Whether to change the address too
 */
function closeDetails({ isNavigation = true }: { readonly isNavigation?: boolean } = {}): void {
  if (detailsKey === null || !detailsPanel) {
    return;
  }
  const locationKey = detailsKey;
  const hadFocus = detailsPanel.hasFocus();
  detailsKey = null;
  detailsPanel.close();
  showDots();
  updateTitle();
  countPage(getPath());
  if (isNavigation) {
    goToList(getAddress());
  }

  if (hadFocus) {
    const isListShown = !MOBILE_QUERY.matches || getListStop() !== "closed";
    document
      .querySelector<HTMLElement>(
        isListShown ? `.rinks-list .rink[data-location-key="${locationKey}"] a` : "#list-toggle"
      )
      ?.focus({ preventScroll: true });
  }
}

/**
 * Updates the details, if they are open, after the rinks, filters or visitor's location changed. Closes
 * them if the park has no rinks anymore.
 */
function updateDetails(): void {
  if (detailsKey === null) {
    return;
  }
  const location = allLocations.get(detailsKey);
  if (location) {
    detailsPanel?.update(getDetailsHtml(location));
    updateTitle();
  } else {
    closeDetails();
  }
}

/**
 * Gets how far below the middle of the map a location should be, in pixels, so that its pin is in the
 * middle of what the search bar, chips and half-open details leave visible. Negative if above.
 */
function getPinShift(): number {
  const mapElement = document.getElementById("map");
  if (!MOBILE_QUERY.matches || !mapElement || !detailsPanel) {
    return 0;
  }
  const visibleMiddle = (getTopInset() + detailsPanel.getHalfTop()) / 2;
  return visibleMiddle + PIN_HEIGHT / 2 - mapElement.clientHeight / 2;
}

/**
 * Gets where the middle of the map should be to show a park whose details are open.
 */
function getParkCenter(
  position: google.maps.LatLngLiteral,
  zoom: number
): google.maps.LatLngLiteral {
  return shiftByPixels(position, { x: 0, y: -getPinShift() }, zoom);
}

/**
 * Opens the details of a location and flies the map to it, whether it was clicked in the list, on the
 * map or in another park's details. The details don't need the map.
 * @param shouldFocus - Whether to move the keyboard's place to the details. Dots can't be clicked with
 *   the keyboard.
 * @param isNavigation - Whether to change the address too
 */
function focusLocation(
  locationKey: string,
  {
    shouldFocus,
    isNavigation = true,
  }: { readonly shouldFocus: boolean; readonly isNavigation?: boolean }
): void {
  const location = allLocations.get(locationKey);
  if (!location) {
    return;
  }
  isMapInUse = true;
  const wasOpen = detailsKey === locationKey;
  const isFromPark = detailsKey !== null;
  detailsKey = locationKey;
  if (!isFromPark) {
    listStopBeforePark = getListStop();
  }
  if (isNavigation && !wasOpen) {
    goToPark(getAddress(), { isFromPark, isListOpen: getListStop() !== "closed" });
  }
  setListStop("closed"); // It covers the map
  if (wasOpen) {
    detailsPanel?.showHalf();
  } else {
    detailsPanel?.open(getDetailsHtml(location), { shouldFocus });
    showDots();
    updateTitle();
    countPage(getPath());
  }

  const { position } = location;
  const currentZoom = map?.getZoom() ?? 0;
  if (!map || (wasOpen && currentZoom >= RINK_FOCUS_ZOOM && map.getBounds()?.contains(position))) {
    return; // Already there
  }
  const zoom = Math.max(currentZoom, RINK_FOCUS_ZOOM);
  cancelFlight?.();
  cancelFlight = flyTo(map, getParkCenter(position, zoom), zoom);
}

/**
 * Handles clicks in the rinks list by opening the clicked rink's park.
 */
function handleRinksListClick(event: MouseEvent): void {
  const target = event.target as HTMLElement;

  // Let links open in new tabs, and let a tap on the update time show the full date and time instead
  if (!isPlainClick(event) || target.closest(".updated-time")) {
    return;
  }

  if (target.closest(".show-hidden-rinks")) {
    clearFilters();
    // The button is gone, so keep the keyboard's place in the list
    (event.currentTarget as HTMLElement)
      .querySelector<HTMLElement>(".rink-name a")
      ?.focus({ preventScroll: true });
    return;
  }

  const locationKey = target.closest<HTMLElement>(".rink.locatable")?.dataset.locationKey;
  if (locationKey) {
    event.preventDefault();
    focusLocation(locationKey, { shouldFocus: true });
  }
}

/**
 * Groups rinks by location, in the same order. Those without coordinates aren't at any.
 */
function toLocations(someRinks: readonly Rink[]): readonly RinkLocation[] {
  return Array.from(groupByLocation(someRinks)).flatMap(([key, rinksThere]) => {
    const firstRink = rinksThere[0];
    if (!firstRink || firstRink.lat === undefined || firstRink.lng === undefined) {
      return [];
    }
    return [
      {
        key,
        rinks: rinksThere,
        position: { lat: firstRink.lat, lng: firstRink.lng },
        isOpen: rinksThere.some((rink) => rink.isOpen),
        name: getMainRink(rinksThere)?.name ?? firstRink.name,
        // Rinks are named after their park, so those at one place often have the same name
        title: [...new Set(rinksThere.map((rink) => rink.name))].join(", "),
      },
    ];
  });
}

/**
 * Shows the locations on the map, each as one dot, or a pin if its details are open. They are in the
 * list's order, so its first rinks are the first to get a word next to their dot.
 */
function showDots(): void {
  dotLayer?.show(locations, detailsKey === null ? null : (allLocations.get(detailsKey) ?? null));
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
  const hiddenCount = filterRinks(rinks, withoutFilters, searchIndex).length;
  return hiddenRinksHtml(hiddenCount, getT(), { isEmpty: true });
}

/**
 * Gets the types whose checkboxes are checked.
 */
function getSelectedTypes(): readonly string[] {
  const checkboxes = document
    .getElementById("type-filter")
    ?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked');
  return Array.from(checkboxes ?? []).map((cb) => cb.value);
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
    checkbox.dataset.count = "filter-type";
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
    const summary = details.querySelector(".type-filter-summary");
    if (!summary) {
      return;
    }
    const checkedCount = details.querySelectorAll('input[type="checkbox"]:checked').length;
    summary.textContent = typeChipText(checkedCount, getT());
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
    summary.textContent = maintenanceChipText(select.value as LastUpdatedFilter, getT());
    menu.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((radio) => {
      radio.checked = radio.value === select.value;
    });
    menu.classList.toggle("has-selection", select.value !== "all");
  });
}

/**
 * Updates the line above each list: "3 open, 219 closed" with the map's dots, which explains them,
 * or "3 of 222 rinks" when filtered. These are rinks, not parks: the cards say how many each has.
 */
function updateResultsSummaries(filteredRinks: readonly FilteredRink[]): void {
  const t = getT();
  const total = rinks.length;
  const shown = filteredRinks.length;
  let html: string;
  if (shown === total) {
    const openCount = rinks.filter((rink) => rink.isOpen).length;
    const closedCount = total - openCount;
    const openText = isSingular(openCount, t) ? t.openCountOne : t.openCountOther;
    const closedText = isSingular(closedCount, t) ? t.closedCountOne : t.closedCountOther;
    html = `<span class="status-counts">${statusHtml(true, openText.replace("{n}", String(openCount)))} ${statusHtml(false, closedText.replace("{n}", String(closedCount)))}</span>`;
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
 * Renders the entire page: filters rinks and updates the list, the map's dots, and the details if
 * they are open. Those stay open even if the filters hide their park.
 */
function render(): void {
  const filterState = getFilterState();
  if (!filterState) {
    return;
  }

  syncFiltersToMobile();
  updateTypeFilterSummaries();
  updateMaintenanceMenus();

  updateAddress(getAddress()); // It has the filters

  const isNearMe = getNearMeCheckboxes().some((checkbox) => checkbox.checked);
  const filteredRinks = filterRinks(
    rinks,
    filterState,
    searchIndex,
    isNearMe ? userLocation : null
  );
  listHtml =
    filteredRinks.length > 0
      ? rinksListHtml(filteredRinks, getT(), {
          allRinks: rinks,
          searchTerm: filterState.searchTerm,
          userLocation,
        })
      : generateNoMatchesHtml(filterState.searchTerm);
  renderList();
  updateResultsSummaries(filteredRinks);

  locations = toLocations(filteredRinks.map(({ rink }) => rink));
  showDots();
  updateDetails();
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
 * Shows the clear buttons if there is a search. On phones, also shows the search instead of the logo
 * while there is one, or while someone is typing one.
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
    const isSearching =
      mobileSearchInput.value.trim() !== "" || document.activeElement === mobileSearchInput;
    document.getElementById("app-header")?.classList.toggle("searching", isSearching);
  }
}

/**
 * Shows the search on phones, ready to type. The results are in the list, so this opens it.
 */
function openMobileSearch(): void {
  document.getElementById("app-header")?.classList.add("searching"); // Or it can't get the focus
  document.getElementById("mobile-search-input")?.focus({ preventScroll: true });
  setListStop("full");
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

/** Gets where a phone's list is. It is always closed on computers, which have another one. */
function getListStop(): ListStop {
  const { classList } = document.body;
  return classList.contains("list-open")
    ? "full"
    : classList.contains("list-half")
      ? "half"
      : "closed";
}

/** Gets how far from the top of the screen a phone's list is when it is halfway */
function getHalfListTop(): number {
  const sheet = document.getElementById("mobile-list-sheet");
  return sheet ? sheet.offsetTop + sheet.offsetHeight * HALF_OFFSET : 0;
}

/**
 * Opens a phone's list all the way or halfway, which leaves the map usable, or lowers it so that only
 * its header shows. The search bar and chips stay usable above it.
 */
function setListStop(stop: ListStop): void {
  // Without rinks, the sheet is only a warning (see freshness.ts)
  const isEmpty = document.body.classList.contains("no-rinks");
  if (stop === getListStop() || (stop !== "closed" && isEmpty)) {
    return;
  }
  const isOpen = stop !== "closed";
  const toggle = document.getElementById("list-toggle");
  const mapContainer = document.getElementById("map-container");
  const list = document.getElementById("mobile-list-scroller");
  if (!toggle || !mapContainer || !list) {
    return;
  }

  const focused = document.activeElement;
  if (focused instanceof HTMLInputElement && (!isOpen || focused.type === "text")) {
    if (stop !== "full") {
      focused.blur(); // Hides the phone's keyboard
    }
  } else if (!isOpen && list.contains(focused)) {
    toggle.focus({ preventScroll: true });
  }
  if (stop === "half") {
    list.scrollTop = 0; // It only scrolls while it is fully open
  }
  document.body.classList.toggle("list-open", stop === "full");
  document.body.classList.toggle("list-half", stop === "half");
  toggle.setAttribute("aria-expanded", String(stop === "full"));
  // Keeps the keyboard and screen readers out of what is covered or off screen
  mapContainer.inert = stop === "full";
  list.inert = !isOpen;
  if (isOpen) {
    closeDetails();
  }
}

/**
 * Raises a phone's list halfway, to show what a filter or "Near me" did, unless it is already open or
 * a park is.
 */
function showListHalf(): void {
  if (MOBILE_QUERY.matches && detailsKey === null && getListStop() === "closed") {
    setListStop("half");
  }
}

/** Opens a phone's list again after a park, to where it was. All the way if it wasn't open. */
function reopenList(): void {
  setListStop(listStopBeforePark === "half" ? "half" : "full");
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
 * Syncs mobile filter values to desktop filters and applies them. Also shows the list, unless this
 * turned the last filter off.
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

  const filterState = getFilterState();
  if (
    filterState &&
    (filterState.showOpenOnly ||
      filterState.showMultipleRinks ||
      filterState.selectedTypes.length > 0 ||
      filterState.lastUpdatedFilter !== "all")
  ) {
    showListHalf();
  }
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
 * Runs something that renders the list again, and keeps the scroll position and the keyboard's place
 * in it.
 */
function keepPlaceInList(update: () => void): void {
  const focusedCard = document.activeElement?.closest<HTMLElement>(".rinks-list .rink");
  const parkKey = focusedCard?.dataset.parkKey;
  const scrollers = Array.from(document.querySelectorAll(".rinks-list-container"));
  const scrollPositions = scrollers.map((scroller) => scroller.scrollTop);

  update();

  scrollers.forEach((scroller, index) => (scroller.scrollTop = scrollPositions[index] ?? 0));
  if (parkKey !== undefined) {
    Array.from(document.querySelectorAll<HTMLElement>(".rinks-list .rink"))
      .find((card) => card.dataset.parkKey === parkKey)
      ?.querySelector<HTMLElement>(".rink-name a")
      ?.focus({ preventScroll: true });
  }
}

/**
 * Shows new rinks: the first ones, or changed ones while the page is open. Then the filters and the
 * open details stay as they are.
 */
function setRinks(newRinks: RinksByLanguage): void {
  const isFirst = !hasRinks;
  rinksByLanguage = newRinks;
  rinks = newRinks[getCurrentLanguage()];
  hasRinks = true;
  allLocations = new Map(toLocations(rinks).map((location) => [location.key, location]));
  searchIndex = createSearchIndex(rinks);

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
    openCount.textContent = openCountText(rinks);
  }

  if (isFirst) {
    followAddress();
  }
  render();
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

  for (const nearMeCheckbox of getNearMeCheckboxes()) {
    nearMeCheckbox.checked = false; // Some browsers remember it when the page is reloaded
    nearMeCheckbox.addEventListener("change", () => void setNearMe(nearMeCheckbox.checked));
  }
  document.querySelectorAll<HTMLElement>(".near-me-chip").forEach((chip) => {
    chip.hidden = !canRequestUserLocation();
  });

  // Set up clear buttons
  document.getElementById("search-clear")?.addEventListener("click", clearSearch);
  document.getElementById("mobile-search-clear")?.addEventListener("click", () => {
    document.getElementById("mobile-search-input")?.blur(); // Buttons don't take the focus on iPhones
    clearSearch();
  });
  document.getElementById("mobile-search-open")?.addEventListener("click", openMobileSearch);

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
      setListStop("full");
      handleSearch();
    });
    mobileSearchInput.addEventListener("click", () => setListStop("full"));
    mobileSearchInput.addEventListener("blur", updateClearButton);
    mobileSearchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        mobileSearchInput.blur(); // Hides the phone's keyboard, which covers the results
      }
    });
  }

  syncFiltersToMobile();
  updateMaintenanceMenus();
  updateClearButton();

  window.addEventListener("popstate", followAddress);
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
 * Tells the styles about getPeekHeight, since the map ends above it. It also ends above a park's
 * details that are pulled down.
 */
function updatePeekHeight(): void {
  const height = Math.max(getPeekHeight(), detailsPanel?.getLowHeight() ?? 0);
  const { style } = document.documentElement;
  if (height > 0) {
    style.setProperty("--peek-height", `${height}px`);
  } else {
    style.removeProperty("--peek-height");
  }
}

/**
 * Shows how fresh the rinks are. A warning about one source depends on what is on screen.
 */
function updateFreshness(): void {
  if (freshness) {
    sourcesOnScreen = getSourcesOnScreen();
    showFreshness(freshness, getT(), sourcesOnScreen);
    updatePeekHeight();
  }
}

/**
 * Gets the sources of the rinks that are on screen, or that were a moment ago and are still close. That
 * is all of them if there is no map.
 */
function getSourcesOnScreen(): ReadonlySet<string> {
  const center = map?.getCenter()?.toJSON();
  const zoom = map?.getZoom();
  // The map may not have loaded yet
  const view = center && zoom !== undefined ? { center, zoom } : getFirstView();
  const { clientWidth: width = 0, clientHeight: height = 0 } = document.getElementById("map") ?? {};
  const shown = rinks.filter((rink) => {
    const { lat, lng, source } = rink;
    if (isMapBlocked || (detailsKey !== null && getLocationKey(rink) === detailsKey)) {
      return true;
    }
    const margin = sourcesOnScreen.has(source) ? OFF_SCREEN_MARGIN : 0;
    return (
      lat !== undefined &&
      lng !== undefined &&
      isInView({ lat, lng }, view, { width, height }, margin)
    );
  });
  return new Set(shown.map(({ source }) => source));
}

/**
 * Sets up the rinks list, on phones the sheet that it is in, and the details that open from it.
 */
function setUpList(): void {
  // Open a rink's park when it is clicked in the desktop or mobile list
  document.querySelectorAll<HTMLElement>(".rinks-list").forEach((list) => {
    list.addEventListener("click", handleRinksListClick);
  });

  detailsPanel = createDetailsPanel({
    onLowHeightChange: updatePeekHeight,
    onAllRinks: () => {
      if (MOBILE_QUERY.matches) {
        reopenList();
      } else {
        closeDetails();
      }
    },
    onPark: (locationKey) => focusLocation(locationKey, { shouldFocus: true }),
    onShowHidden: clearFilters,
  });
  // On a park's page, the server already opened its details
  detailsKey =
    document.querySelector<HTMLElement>(".details-open .park")?.dataset.locationKey ?? null;
  isMapInUse = detailsKey !== null;

  // Set up the mobile list sheet
  const mobileList = document.getElementById("mobile-list");
  const mobileListSheet = document.getElementById("mobile-list-sheet");
  if (mobileListSheet) {
    // The whole header is a button, not just the arrow in it
    for (const id of ["mobile-list-header", "mobile-data-warnings"]) {
      document
        .getElementById(id)
        ?.addEventListener("click", () =>
          setListStop(getListStop() === "full" ? "closed" : "full")
        );
    }
    makeSheetDraggable({
      sheet: mobileListSheet,
      getStops: () => [
        0,
        mobileListSheet.offsetHeight * HALF_OFFSET,
        mobileListSheet.offsetHeight - getPeekHeight(),
      ],
      getStop: () => LIST_STOPS.indexOf(getListStop()),
      setStop: (index) => setListStop(LIST_STOPS[index] ?? "closed"),
    });
    // What the keyboard goes to may be below the screen, so raise the list. This doesn't look at where
    // it is now, since the list may still be rising.
    document.getElementById("mobile-list-scroller")?.addEventListener("focusin", (event) => {
      if (getListStop() === "half" && event.target instanceof Element) {
        const fromTop =
          event.target.getBoundingClientRect().bottom - mobileListSheet.getBoundingClientRect().top;
        if (fromTop > mobileListSheet.offsetHeight * (1 - HALF_OFFSET)) {
          setListStop("full");
        }
      }
    });
  }
  mobileList?.addEventListener("click", (e) => {
    // Tapping the map above the open sheet closes it
    if (e.target === mobileList) {
      setListStop("closed");
    }
  });
  document.addEventListener(
    "keydown",
    (e) => {
      // Escape first closes what is open over the sheets. This runs before that (capture).
      if (e.key === "Escape" && !document.querySelector(".about-overlay.open, .chip-menu[open]")) {
        closeDetails();
        setListStop("closed");
      }
    },
    { capture: true }
  );
  window.addEventListener("resize", updatePeekHeight); // The warning can wrap differently
  MOBILE_QUERY.addEventListener("change", () => {
    setListStop("closed");
    detailsPanel?.showHalf();
    renderList();
    map?.setOptions(getMapControls());
  });
}

/**
 * Initializes the application. The map doesn't wait for the rinks, nor the rinks for the map, so each
 * works without the other.
 */
function init(): void {
  // Visitors who haven't allowed this yet are only asked when they press the location button. Start
  // now, so that the location may be ready by the time the map is.
  const initialLocation = isUserLocationAllowed().then((isAllowed) =>
    isAllowed ? requestUserLocation() : null
  );

  setUpFilters();
  setUpList();
  // The rinks haven't loaded, so getPath doesn't know the park that the server opened
  countPage(detailsKey === null ? getT().homePath : window.location.pathname);
  const firstRinks = new Promise<void>((resolve) => {
    followRinks({
      onRinks: (newRinks) => {
        keepPlaceInList(() => setRinks(newRinks));
        resolve();
      },
      onFreshness: (newFreshness) => {
        freshness = newFreshness;
        updateFreshness();
      },
    });
  });

  void Promise.all([initialLocation, firstRinks]).then(([location]) => showNeighborhood(location));

  // Initialize map when Google Maps is ready
  const startMap = (): void => {
    initMap();
    const locateButton = document.getElementById("locate-button");
    if (locateButton && canRequestUserLocation()) {
      locateButton.hidden = false;
      locateButton.addEventListener("click", () => void locateUser());
    }
  };
  if (typeof google !== "undefined" && google.maps) {
    startMap();
  } else {
    // Google Maps may never load, for example if it is blocked
    window.addEventListener("load", () => {
      if (typeof google !== "undefined" && google.maps) {
        startMap();
      } else {
        isMapBlocked = true;
        updateFreshness();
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
