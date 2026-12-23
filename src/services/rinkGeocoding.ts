import { parseMontrealRinks } from "../parsers/montrealRinks.js";
import { geocodeAddresses } from "./geocoding.js";
import type { RinksByLanguage } from "./rinkStore.js";
import type { Rink } from "../types/rink.js";

/**
 * Fetches rinks and geocodes their addresses.
 * @returns The same rinks in both languages, with geocoding data
 */
export async function getGeocodedRinks(): Promise<RinksByLanguage> {
  // Parse rinks from Montreal pages (both languages)
  const { rinksEn, rinksFr } = await parseMontrealRinks();

  // Get unique addresses from both language versions
  const allAddresses = [...new Set([...rinksFr, ...rinksEn].map((rink) => rink.address))];

  // Geocode addresses
  const geocodingMap = await geocodeAddresses(allAddresses);

  // Merge rinks with geocoding data
  const geocodeRinks = (rinks: readonly Rink[]): Rink[] => {
    return rinks.map((rink) => {
      const geocoding = geocodingMap.get(rink.address);
      return {
        ...rink,
        lat: geocoding?.lat,
        lng: geocoding?.lng,
      };
    });
  };

  return { en: geocodeRinks(rinksEn), fr: geocodeRinks(rinksFr) };
}
