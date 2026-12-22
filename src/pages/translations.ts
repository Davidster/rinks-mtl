export type Language = "en" | "fr";

export interface Translations {
  readonly lang: Language;
  readonly htmlLang: string;
  readonly siteTitle: string;
  readonly metaDescription: string;
  readonly introText: string;
  readonly searchPlaceholder: string;
  readonly clearSearch: string;
  readonly showOpenOnly: string;
  readonly showMultipleRinks: string;
  readonly rinkType: string;
  /** Shown after rinkType when some types are checked; {n} is the count */
  readonly typesSelectedOne: string;
  readonly typesSelectedOther: string;
  readonly recentMaintenance: string;
  /** The maintenance menu's first option, which turns the filter off */
  readonly anyTime: string;
  readonly clearFilter: string;
  readonly showMyLocation: string;
  readonly last4Hours: string;
  readonly last12Hours: string;
  readonly last24Hours: string;
  readonly last7Days: string;
  readonly type: string;
  readonly status: string;
  readonly lastUpdated: string;
  readonly address: string;
  readonly open: string;
  readonly closed: string;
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
    siteTitle: "Patinoires extérieures à Montréal – Carte interactive et entretien récent",
    metaDescription:
      "Carte interactive des patinoires extérieures de Montréal avec conditions de glace en temps réel, mises à jour d'entretien récentes et emplacements dans toute la ville. Données provenant du site Web officiel de la Ville de Montréal.",
    introText:
      "Carte interactive des patinoires extérieures de Montréal montrant les conditions de glace en temps réel, les mises à jour d'entretien récentes et les emplacements dans toute la ville. Trouvez votre patinoire extérieure la plus proche et vérifiez si elle est ouverte avant de partir.",
    searchPlaceholder: "Rechercher par nom, parc ou rue",
    clearSearch: "Effacer la recherche",
    showOpenOnly: "Ouvertes",
    showMultipleRinks: "Parcs avec 2+ patinoires",
    rinkType: "Type de patinoire",
    typesSelectedOne: "{n} sélectionné",
    typesSelectedOther: "{n} sélectionnés",
    recentMaintenance: "Entretien récent",
    anyTime: "N'importe quand",
    clearFilter: "Effacer le filtre",
    showMyLocation: "Afficher ma position",
    last4Hours: "Entretien il y a moins de 4 h",
    last12Hours: "Entretien il y a moins de 12 h",
    last24Hours: "Entretien il y a moins de 24 h",
    last7Days: "Entretien il y a moins de 7 jours",
    type: "Type :",
    status: "Statut :",
    lastUpdated: "Dernière mise à jour :",
    address: "Adresse :",
    open: "Ouverte",
    closed: "Fermée",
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
    siteTitle: "Outdoor Hockey Rinks in Montreal – Live Map & Recent Maintenance",
    metaDescription:
      "Interactive map of Montreal's outdoor hockey rinks (patinoires extérieures) with real-time ice conditions, recent maintenance updates, and locations across the city. Data sourced from the official City of Montreal website.",
    introText:
      "Interactive map of Montreal's outdoor hockey rinks (patinoires extérieures à Montréal) showing real-time ice conditions, recent maintenance updates, and locations across the city. Find your nearest outdoor rink (ODR) and check if it's open before you head out.",
    searchPlaceholder: "Search by name, park or street",
    clearSearch: "Clear search",
    showOpenOnly: "Open now",
    showMultipleRinks: "Parks with 2+ rinks",
    rinkType: "Rink type",
    typesSelectedOne: "{n} selected",
    typesSelectedOther: "{n} selected",
    recentMaintenance: "Recent maintenance",
    anyTime: "Any time",
    clearFilter: "Clear filter",
    showMyLocation: "Show my location",
    last4Hours: "Maintained in last 4 h",
    last12Hours: "Maintained in last 12 h",
    last24Hours: "Maintained in last 24 h",
    last7Days: "Maintained in last 7 days",
    type: "Type:",
    status: "Status:",
    lastUpdated: "Last Updated:",
    address: "Address:",
    open: "Open",
    closed: "Closed",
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
