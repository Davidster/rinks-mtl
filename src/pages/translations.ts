export type Language = "en" | "fr";

export interface Translations {
  readonly lang: Language;
  readonly htmlLang: string;
  readonly metaDescription: string;
  /** For a park's page. {park} is its name and address, and {types} its rinks' types. */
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
  /** What visits.ts counts, and what GoatCounter records. These have to stay true. */
  readonly countingTitle: string;
  readonly countingWhy: string;
  /** {goatcounter} is a link to it */
  readonly countingWhat: string;
  readonly countingChoice: string;
  /** Name of the switch */
  readonly allowAnalytics: string;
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
      "La carte des patinoires extérieures de Montréal, pour le hockey et le patin libre. Voyez lesquelles sont ouvertes avant de chausser vos patins.",
    searchPlaceholder: "Rechercher par nom, parc ou rue",
    shortSearchPlaceholder: "Nom, parc ou rue",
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
    countingTitle: "Vie privée",
    countingWhy:
      "Je compte les visites et les fonctions utilisées, pour savoir quoi améliorer. Rien de tout cela ne permet de remonter jusqu'à vous. Ce que vous tapez dans la recherche et votre géolocalisation ne sont jamais enregistrés.",
    countingWhat:
      "Les statistiques passent par {goatcounter}, une plateforme libre et respectueuse de la vie privée, qui n'utilise pas de témoins (cookies) et ne conserve pas votre adresse IP. Elle enregistre les pages et les fonctions que vous utilisez, le site d'où vous venez, votre pays, ainsi que votre navigateur, votre système d'exploitation et la taille de votre écran.",
    countingChoice: "Si cela ne vous convient pas, n'hésitez pas à les désactiver ci-dessous :",
    allowAnalytics: "Autoriser les statistiques d'utilisation",
    welcomeTitle: "Patinou : patinoires extérieures de Montréal",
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
      "A map of Montreal's outdoor skating and hockey rinks. See which ones are open before you lace up.",
    searchPlaceholder: "Search by name, park or street",
    shortSearchPlaceholder: "Name, park or street",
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
    countingTitle: "Privacy",
    countingWhy:
      "I count visits and which features get used, so I know what to improve. None of this can be traced back to you. What you type in the search box and your geolocation are never recorded.",
    countingWhat:
      "The analytics run on {goatcounter}, an open-source, privacy-friendly platform that doesn't use cookies or store your IP address. It records the pages and features you use, the site you came from, your country, and your browser, operating system and screen size.",
    countingChoice: "If you're not comfortable with that, feel free to turn it off below:",
    allowAnalytics: "Allow analytics",
    welcomeTitle: "Patinou: Montreal outdoor rinks",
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
