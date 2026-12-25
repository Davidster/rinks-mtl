export type Language = "en" | "fr";

export interface Translations {
  readonly lang: Language;
  readonly htmlLang: string;
  readonly metaDescription: string;
  /** For a park's page. {park} is its name and address, and {types} its rinks' types. */
  readonly parkDescription: string;
  readonly introText: string;
  readonly searchPlaceholder: string;
  readonly clearSearch: string;
  readonly nearMe: string;
  readonly showOpenOnly: string;
  readonly showMultipleRinks: string;
  readonly clearFilter: string;
  readonly showMyLocation: string;
  readonly type: string;
  readonly status: string;
  readonly lastUpdated: string;
  readonly address: string;
  readonly yes: string;
  readonly no: string;
  readonly rink: string;
  readonly language: string;
  readonly aboutThisMap: string;
  readonly close: string;
  readonly welcomeTitle: string;
  readonly welcomeSubtitle: string;
  readonly cityOfMontreal: string;
  /** Name of the mobile button that opens and closes the list, for screen readers */
  readonly rinksList: string;
}

const translations: Record<Language, Translations> = {
  fr: {
    lang: "fr",
    htmlLang: "fr",
    parkDescription:
      "{park}. Voyez si la patinoire est ouverte avant de partir, d'après la Ville de Montréal : {types}. Avec l'itinéraire et les patinoires à proximité.",
    metaDescription:
      "Carte interactive des patinoires extérieures de Montréal avec conditions de glace en temps réel, mises à jour d'entretien récentes et emplacements dans toute la ville. Données provenant du site Web officiel de la Ville de Montréal.",
    introText:
      "Carte interactive des patinoires extérieures de Montréal montrant les conditions de glace en temps réel, les mises à jour d'entretien récentes et les emplacements dans toute la ville. Trouvez votre patinoire extérieure la plus proche et vérifiez si elle est ouverte avant de partir.",
    searchPlaceholder: "Rechercher par nom, parc ou rue",
    clearSearch: "Effacer la recherche",
    nearMe: "Près de moi",
    showOpenOnly: "Ouvertes",
    showMultipleRinks: "Parcs avec 2+ patinoires",
    clearFilter: "Effacer le filtre",
    showMyLocation: "Afficher ma position",
    type: "Type :",
    status: "Statut :",
    lastUpdated: "Dernière mise à jour :",
    address: "Adresse :",
    yes: "Oui",
    no: "Non",
    rink: "Patinoire",
    language: "Langue",
    aboutThisMap: "À propos de cette carte",
    close: "Fermer",
    welcomeTitle: "Patinoires extérieures de Montréal",
    welcomeSubtitle: "Conditions de glace en direct de la",
    cityOfMontreal: "Ville de Montréal",
    rinksList: "Liste des patinoires",
  },
  en: {
    lang: "en",
    htmlLang: "en",
    parkDescription:
      "{park}. Check if the rink is open before you head out, from the City of Montréal: {types}. With directions and other rinks nearby.",
    metaDescription:
      "Interactive map of Montreal's outdoor hockey rinks (patinoires extérieures) with real-time ice conditions, recent maintenance updates, and locations across the city. Data sourced from the official City of Montreal website.",
    introText:
      "Interactive map of Montreal's outdoor hockey rinks (patinoires extérieures à Montréal) showing real-time ice conditions, recent maintenance updates, and locations across the city. Find your nearest outdoor rink (ODR) and check if it's open before you head out.",
    searchPlaceholder: "Search by name, park or street",
    clearSearch: "Clear search",
    nearMe: "Near me",
    showOpenOnly: "Open now",
    showMultipleRinks: "Parks with 2+ rinks",
    clearFilter: "Clear filter",
    showMyLocation: "Show my location",
    type: "Type:",
    status: "Status:",
    lastUpdated: "Last Updated:",
    address: "Address:",
    yes: "Yes",
    no: "No",
    rink: "Rink",
    language: "Language",
    aboutThisMap: "About this map",
    close: "Close",
    welcomeTitle: "Montreal outdoor rinks",
    welcomeSubtitle: "Live ice conditions from the",
    cityOfMontreal: "City of Montréal",
    rinksList: "List of rinks",
  },
};

export function getTranslations(lang: Language): Translations {
  return translations[lang];
}

export function isValidLanguage(lang: string): lang is Language {
  return lang === "en" || lang === "fr";
}
