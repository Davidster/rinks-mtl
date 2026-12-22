/**
 * Finding the visitor and showing them on the map. The location stays in the browser: it is never
 * sent to our server.
 */

import { getLatStretch, PIXELS_PER_DEGREE, shiftByPixels } from "./mapGeometry.js";

// Phones that only share an approximate location are off by a few kilometers, which still shows the
// right part of the city. Anything vaguer (e.g. guessed from an IP address) could be anywhere.
const MAX_ACCURACY_METERS = 5000;
const TIMEOUT_MS = 15_000; // For each of the two attempts
const MAX_AGE_MS = 5 * 60 * 1000;

const DOT_ICON_SIZE = 24;

/** Why there is no location: the visitor refused, or it can't be found or is too vague */
export type LocationFailure = "denied" | "unavailable";

/**
 * Checks if the browser can give locations, which it only does on HTTPS pages and localhost.
 */
export function canRequestUserLocation(): boolean {
  return window.isSecureContext && "geolocation" in navigator;
}

/**
 * Asks the browser for the visitor's location, which makes it ask them for permission the first
 * time.
 */
export async function requestUserLocation(): Promise<google.maps.LatLngLiteral | LocationFailure> {
  if (!canRequestUserLocation()) {
    return "unavailable";
  }
  const location = await getPosition({ enableHighAccuracy: true, maximumAge: MAX_AGE_MS });
  // GPS may not work indoors, where Wi-Fi and cell towers can still give a location
  return location === "unavailable"
    ? getPosition({ enableHighAccuracy: false, maximumAge: 0 })
    : location;
}

function getPosition(
  options: PositionOptions
): Promise<google.maps.LatLngLiteral | LocationFailure> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve(
          coords.accuracy <= MAX_ACCURACY_METERS
            ? { lat: coords.latitude, lng: coords.longitude }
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
      zIndex: 3, // Above the rinks
      clickable: false,
    });
  }
  dot.setPosition(position);
  dot.setMap(map);
}

/**
 * Gets the approximate distance between two nearby locations, in kilometers.
 */
export function distanceKm(a: google.maps.LatLngLiteral, b: google.maps.LatLngLiteral): number {
  const kmPerDegree = 111.2;
  const middleLat = (((a.lat + b.lat) / 2) * Math.PI) / 180;
  return kmPerDegree * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(middleLat));
}

/**
 * Gets the view that shows the visitor halfway across the window, like Google Maps does, rather
 * than halfway across the map, which the sidebar pushes to the right. It is as close as the zoom
 * range allows while showing all the nearby positions, with some space around them.
 * @param topInset - Height covered by the controls that float over the top of the map
 */
export function getViewAroundUser(
  map: google.maps.Map,
  user: google.maps.LatLngLiteral,
  nearby: readonly google.maps.LatLngLiteral[],
  {
    minZoom,
    maxZoom,
    topInset,
  }: { readonly minZoom: number; readonly maxZoom: number; readonly topInset: number }
): { readonly center: google.maps.LatLngLiteral; readonly zoom: number } {
  const margin = 32;
  const { left, width, height } = map.getDiv().getBoundingClientRect();
  // Where to show the visitor, from the left of the map. In a narrow window, the middle could be
  // right next to the sidebar or behind it.
  const userX = Math.max(window.innerWidth / 2 - left, width / 4);

  const spaceY = height / 2 - topInset;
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

  return { center: shiftByPixels(user, { x: width / 2 - userX, y: 0 }, zoom), zoom };
}
