/** Pixels per degree of longitude at zoom 0, where the whole world is 256 pixels wide */
export const PIXELS_PER_DEGREE = 256 / 360;

/**
 * Gets how much taller than wide a degree is drawn at a latitude, since Mercator stretches it.
 */
export function getLatStretch(lat: number): number {
  return 1 / Math.cos((lat * Math.PI) / 180);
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
