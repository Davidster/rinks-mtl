/** Pixels per degree of longitude at zoom 0, where the whole world is 256 pixels wide */
export const PIXELS_PER_DEGREE = 256 / 360;

/**
 * Gets how much taller than wide a degree is drawn at a latitude, since Mercator stretches it.
 */
export function getLatStretch(lat: number): number {
  return 1 / Math.cos((lat * Math.PI) / 180);
}

/**
 * Gets where a position is on a map of the whole world at a zoom level, in pixels. Only useful to
 * compare positions, since x and y are 0 where the equator meets the prime meridian.
 */
export function toPixels(
  { lat, lng }: google.maps.LatLngLiteral,
  zoom: number
): { readonly x: number; readonly y: number } {
  const pixelsPerDegree = PIXELS_PER_DEGREE * 2 ** zoom;
  const mercatorLat = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * (180 / Math.PI);
  return { x: lng * pixelsPerDegree, y: -mercatorLat * pixelsPerDegree };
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
 * Checks whether a position is on a map with a size and a camera.
 * @param margin - How many pixels outside of it still count
 */
export function isInView(
  position: google.maps.LatLngLiteral,
  { center, zoom }: { readonly center: google.maps.LatLngLiteral; readonly zoom: number },
  { width, height }: { readonly width: number; readonly height: number },
  margin: number
): boolean {
  const point = toPixels(position, zoom);
  const middle = toPixels(center, zoom);
  return (
    Math.abs(point.x - middle.x) <= width / 2 + margin &&
    Math.abs(point.y - middle.y) <= height / 2 + margin
  );
}

/** The opposite of toPixels */
export function fromPixels(
  { x, y }: { readonly x: number; readonly y: number },
  zoom: number
): google.maps.LatLngLiteral {
  const pixelsPerDegree = PIXELS_PER_DEGREE * 2 ** zoom;
  const mercatorLat = ((-y / pixelsPerDegree) * Math.PI) / 180;
  return {
    lat: (Math.atan(Math.exp(mercatorLat)) * 360) / Math.PI - 90,
    lng: x / pixelsPerDegree,
  };
}

/**
 * Gets the position a few pixels to the right of (x) and below (y) another one at a zoom level.
 */
export function shiftByPixels(
  { lat, lng }: google.maps.LatLngLiteral,
  { x, y }: { readonly x: number; readonly y: number },
  zoom: number
): google.maps.LatLngLiteral {
  const pixelsPerDegree = PIXELS_PER_DEGREE * 2 ** zoom;
  return {
    lat: lat - y / (pixelsPerDegree * getLatStretch(lat)),
    lng: lng + x / pixelsPerDegree,
  };
}
