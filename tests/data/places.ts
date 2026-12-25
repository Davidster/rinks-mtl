/**
 * The places that rinks are at. Each one is a dot on the map.
 */

import { getMainRink, groupByLocation, type Rink } from "../../src/public/rinkFilters.js";

export interface Place {
  readonly lat: number;
  readonly lng: number;
  readonly name: string;
  readonly isOpen: boolean;
}

export function getPlaces(allRinks: readonly Rink[]): readonly Place[] {
  return [...groupByLocation(allRinks).values()].flatMap((rinks) => {
    const main = getMainRink(rinks);
    const isOpen = rinks.some((rink) => rink.isOpen);
    return main?.lat !== undefined && main.lng !== undefined
      ? [{ lat: main.lat, lng: main.lng, name: main.name, isOpen }]
      : [];
  });
}

/** Gets the open or closed place that is the farthest from any other, so there's room to click */
export function getLonelyPlace(
  places: readonly Place[],
  { isOpen }: { readonly isOpen: boolean }
): Place {
  const getSpace = (place: Place): number =>
    Math.min(
      ...places
        .filter((other) => other !== place)
        .map((other) => Math.hypot(place.lat - other.lat, (place.lng - other.lng) * 0.7))
    );
  const [loneliest] = places
    .filter((place) => place.isOpen === isOpen)
    .sort((a, b) => getSpace(b) - getSpace(a));
  if (!loneliest) {
    throw new Error("There is no such place");
  }
  return loneliest;
}
