export type Language = "en" | "fr";

export interface Translations {
  readonly lang: Language;
  readonly htmlLang: string;
  readonly metaDescription: string;
  /** For a park's page. {park} is its name, address and city, and {types} its rinks' types. */
  readonly parkDescription: string;
  readonly introText: string;
  readonly searchPlaceholder: string;
  /** What phones show in the search instead, which has less room */
  readonly shortSearchPlaceholder: string;
  /** Name of the button that shows the search on phones, for screen readers */
  readonly openSearch: string;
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
  /** Title of the choice between light and dark mode, and its options */
  readonly colors: string;
  readonly automaticColors: string;
  readonly lightColors: string;
  readonly darkColors: string;
  /** What visits.ts counts, and what GoatCounter records. These have to stay true. */
  readonly countingTitle: string;
  readonly countingWhy: string;
  /** {goatcounter} is a link to it */
  readonly countingWhat: string;
  readonly countingChoice: string;
  /** Name of the switch */
  readonly allowAnalytics: string;
  readonly welcomeTitle: string;
  /** Followed by the cities, with nextCity between them and lastCity before the last one */
  readonly welcomeSubtitle: string;
  readonly nextCity: string;
  readonly lastCity: string;
  /** Name of the mobile button that opens and closes the list, for screen readers */
  readonly rinksList: string;
}

const translations: Record<Language, Translations> = {
  fr: {
    lang: "fr",
    htmlLang: "fr",
    parkDescription:
      "{park}. Voyez si la patinoire est ouverte avant de partir, d'après la Ville de {city} : {types}. Avec l'itinéraire et les patinoires à proximité.",
    metaDescription:
      "Carte interactive des patinoires extérieures de Montréal avec conditions de glace en temps réel, mises à jour d'entretien récentes et emplacements dans toute la ville. Données provenant des sites Web officiels des villes.",
    introText:
      "La carte des patinoires extérieures de Montréal, pour le hockey et le patin libre. Voyez lesquelles sont ouvertes avant de chausser vos patins.",
    searchPlaceholder: "Rechercher par parc, rue ou ville",
    shortSearchPlaceholder: "Parc, rue ou ville",
    openSearch: "Rechercher",
    clearSearch: "Effacer la recherche",
    nearMe: "Près de moi",
    showOpenOnly: "Ouvertes",
    showMultipleRinks: "2+ patinoires",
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
    aboutThisMap: "À propos de Patinou",
    close: "Fermer",
    colors: "Apparence",
    automaticColors: "Automatique",
    lightColors: "Clair",
    darkColors: "Sombre",
    countingTitle: "Vie privée",
    countingWhy:
      "Je compte les visites et les fonctions utilisées, pour savoir quoi améliorer. Ce que vous tapez dans la recherche et votre géolocalisation ne sont jamais enregistrés.",
    countingWhat:
      "Les statistiques passent par {goatcounter}, une plateforme libre et respectueuse de la vie privée, qui n'utilise pas de témoins (cookies). Elle enregistre les pages et les fonctions que vous utilisez, le site d'où vous venez, votre pays, ainsi que votre navigateur, votre système d'exploitation et la taille de votre écran.",
    countingChoice: "Si cela ne vous convient pas, n'hésitez pas à les désactiver ci-dessous :",
    allowAnalytics: "Autoriser les statistiques d'utilisation",
    welcomeTitle: "Patinou : patinoires extérieures de Montréal",
    welcomeSubtitle: "Conditions de glace en direct des villes de",
    nextCity: ", de ",
    lastCity: " et de ",
    rinksList: "Liste des patinoires",
  },
  en: {
    lang: "en",
    htmlLang: "en",
    parkDescription:
      "{park}. Check if the rink is open before you head out, from the City of {city}: {types}. With directions and other rinks nearby.",
    metaDescription:
      "Interactive map of Montreal's outdoor hockey rinks (patinoires extérieures) with real-time ice conditions, recent maintenance updates, and locations across the city. Data sourced from the cities' official websites.",
    introText:
      "A map of Montreal's outdoor skating and hockey rinks. See which ones are open before you lace up.",
    searchPlaceholder: "Search by park, street or city",
    shortSearchPlaceholder: "Park, street or city",
    openSearch: "Search",
    clearSearch: "Clear search",
    nearMe: "Near me",
    showOpenOnly: "Open now",
    showMultipleRinks: "2+ rinks",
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
    aboutThisMap: "About Patinou",
    close: "Close",
    colors: "Appearance",
    automaticColors: "Automatic",
    lightColors: "Light",
    darkColors: "Dark",
    countingTitle: "Privacy",
    countingWhy:
      "I count visits and which features get used, so I know what to improve. What you type in the search box and your geolocation are never recorded.",
    countingWhat:
      "The analytics run on {goatcounter}, an open-source, privacy-friendly platform that doesn't use cookies. It records the pages and features you use, the site you came from, your country, and your browser, operating system and screen size.",
    countingChoice: "If you're not comfortable with that, feel free to turn it off below:",
    allowAnalytics: "Allow analytics",
    welcomeTitle: "Patinou: Montreal outdoor rinks",
    welcomeSubtitle: "Live ice conditions from the cities of",
    nextCity: ", ",
    lastCity: " and ",
    rinksList: "List of rinks",
  },
};

export function getTranslations(lang: Language): Translations {
  return translations[lang];
}

export function isValidLanguage(lang: string): lang is Language {
  return lang === "en" || lang === "fr";
}
