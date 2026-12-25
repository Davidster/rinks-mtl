/**
 * Finding the visitor and showing them on the map. The location stays in the browser: it is never
 * sent to our server.
 */

import { getLatStretch, PIXELS_PER_DEGREE, shiftByPixels } from "./mapGeometry.js";

// Phones that only share an approximate location are off by a few kilometers, which still shows the
// right part of the city. Anything vaguer (e.g. guessed from an IP address) could be anywhere.
const MAX_ACCURACY_METERS = 5000;
// A rough location that is at least this good is precise enough for the distances in the list
const GOOD_ACCURACY_METERS = 100;
const TIMEOUT_MS = 15_000; // For each of the two attempts
const MAX_AGE_MS = 5 * 60 * 1000;

const DOT_ICON_SIZE = 24;

/** Why there is no location: the visitor refused, or it can't be found or is too vague */
export type LocationFailure = "denied" | "unavailable";

export interface UserLocation {
  readonly position: google.maps.LatLngLiteral;
  /** A more precise position, which can take many seconds. Null if there is none. */
  readonly better: Promise<google.maps.LatLngLiteral | null>;
}

interface FoundPosition {
  readonly position: google.maps.LatLngLiteral;
  readonly accuracy: number;
}

/**
 * Checks if the browser can give locations, which it only does on HTTPS pages and localhost.
 */
export function canRequestUserLocation(): boolean {
  return window.isSecureContext && "geolocation" in navigator;
}

/**
 * Checks if the visitor already allowed the site to locate them, so that requestUserLocation won't
 * make the browser ask them. False if the browser can't tell.
 */
export async function isUserLocationAllowed(): Promise<boolean> {
  try {
    const { state } = await navigator.permissions.query({ name: "geolocation" });
    return state === "granted";
  } catch {
    return false;
  }
}

/**
 * Asks the browser for the visitor's location, which makes it ask them for permission unless they
 * already gave it. So this is only for when they press a button, or if isUserLocationAllowed.
 *
 * Starts with the rough location, from Wi-Fi or cell towers, since a precise one can take very long,
 * mostly indoors and on computers without GPS.
 */
export async function requestUserLocation(): Promise<UserLocation | LocationFailure> {
  if (!canRequestUserLocation()) {
    return "unavailable";
  }
  const rough = await getPosition({ enableHighAccuracy: false, maximumAge: MAX_AGE_MS });
  if (rough === "denied") {
    return rough;
  }
  if (rough !== "unavailable" && rough.accuracy <= GOOD_ACCURACY_METERS) {
    return { position: rough.position, better: Promise.resolve(null) };
  }
  const precise = getPosition({ enableHighAccuracy: true, maximumAge: 0 });
  if (rough !== "unavailable") {
    const better = precise.then((found) =>
      typeof found !== "string" && found.accuracy < rough.accuracy ? found.position : null
    );
    return { position: rough.position, better };
  }
  const found = await precise;
  return typeof found === "string"
    ? found
    : { position: found.position, better: Promise.resolve(null) };
}

function getPosition(options: PositionOptions): Promise<FoundPosition | LocationFailure> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve(
          coords.accuracy <= MAX_ACCURACY_METERS
            ? {
                position: { lat: coords.latitude, lng: coords.longitude },
                accuracy: coords.accuracy,
              }
            : "unavailable"
        ),
      (error) => resolve(error.code === error.PERMISSION_DENIED ? "denied" : "unavailable"),
      { ...options, timeout: TIMEOUT_MS }
    );
  });
}

let dot: google.maps.Marker | null = null;

/**
 * Shows the visitor on the map the way Google Maps does: a small blue dot with a halo. Clicks go
 * through it, so that it can't block a rink's marker.
 */
export function showUserLocation(map: google.maps.Map, position: google.maps.LatLngLiteral): void {
  if (!dot) {
    const svg = `
      <svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        <circle cx="12" cy="12" r="12" fill="#4285f4" fill-opacity="0.3"/>
        <circle cx="12" cy="12" r="7" fill="#ffffff"/>
        <circle cx="12" cy="12" r="5.5" fill="#4285f4"/>
      </svg>
    `;
    dot = new google.maps.Marker({
      icon: {
        url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
        scaledSize: new google.maps.Size(DOT_ICON_SIZE, DOT_ICON_SIZE),
        anchor: new google.maps.Point(DOT_ICON_SIZE / 2, DOT_ICON_SIZE / 2),
      },
      zIndex: 4, // Above the rinks
      clickable: false,
    });
  }
  dot.setPosition(position);
  dot.setMap(map);
}

/**
 * Gets the view that shows the visitor halfway across the window, like Google Maps does, rather
 * than halfway across the map, which the sidebar pushes to the right. It is as close as the zoom
 * range allows while showing all the nearby positions, with some space around them.
 * @param topInset - Height covered by the controls that float over the top of the map
 * @param bottomInset - Height covered by a sheet at the bottom. The visitor is in the middle of what
 *   it leaves visible.
 */
export function getViewAroundUser(
  map: google.maps.Map,
  user: google.maps.LatLngLiteral,
  nearby: readonly google.maps.LatLngLiteral[],
  {
    minZoom,
    maxZoom,
    topInset,
    bottomInset,
  }: {
    readonly minZoom: number;
    readonly maxZoom: number;
    readonly topInset: number;
    readonly bottomInset: number;
  }
): { readonly center: google.maps.LatLngLiteral; readonly zoom: number } {
  const margin = 32;
  const { left, width, height } = map.getDiv().getBoundingClientRect();
  // Where to show the visitor, from the left of the map. In a narrow window, the middle could be
  // right next to the sidebar or behind it.
  const userX = Math.max(window.innerWidth / 2 - left, width / 4);
  const userY = Math.min(height / 2, (topInset + height - bottomInset) / 2);

  const spaceY = userY - topInset;
  const latStretch = getLatStretch(user.lat);
  const zooms = nearby.flatMap(({ lat, lng }) => {
    const spaceX = lng < user.lng ? userX : width - userX;
    return [
      Math.log2((spaceX - margin) / (Math.abs(lng - user.lng) * PIXELS_PER_DEGREE)),
      Math.log2((spaceY - margin) / (Math.abs(lat - user.lat) * PIXELS_PER_DEGREE * latStretch)),
    ];
  });
  // The map would round the zoom itself, which would move the visitor away from the middle
  const zoom = Math.max(minZoom, Math.floor(Math.min(maxZoom, ...zooms)));

  return {
    center: shiftByPixels(user, { x: width / 2 - userX, y: height / 2 - userY }, zoom),
    zoom,
  };
}
