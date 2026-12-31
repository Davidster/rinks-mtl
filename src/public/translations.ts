import type { LastUpdatedFilter } from "./rinkFilters.js";

export type Language = "en" | "fr";

export interface ClientTranslations {
  /** BCP 47 locale for dates and times */
  readonly locale: string;
  readonly homePath: string;
  /** {city} is like "montreal", and {park} like "parc-jarry" (see parkLinks.ts) */
  readonly parkPath: string;
  readonly siteTitle: string;
  /** {name} is the park */
  readonly parkTitle: string;
  readonly statusOpen: string;
  readonly statusClosed: string;
  /** Lowercase; capitalized where it starts a line */
  readonly today: string;
  readonly yesterday: string;
  readonly directions: string;
  readonly cityPage: string;
  /** Goes from a park's details to the list. Short, since it is next to the park's name. */
  readonly allRinks: string;
  /** {when} is like "today 10:06 a.m.", or like "Dec 22" in the second one */
  readonly statusUpdated: string;
  readonly statusUpdatedOn: string;
  /** For open rinks whose last update is old; {when} is like "December 16" */
  readonly notUpdatedSince: string;
  /** For parks whose city never says when it updated them */
  readonly updateTimeUnknown: string;
  /** Above the rinks closest to a park; {name} is the park */
  readonly nearbyRinks: string;
  /** {distance} is like "1.2 km" */
  readonly distanceFromHere: string;
  /** {shown} rinks match the filters out of {total} */
  readonly shownOfTotal: string;
  /** {n} is the number of rinks, or for a park like "2/3" */
  readonly openCountOne: string;
  readonly openCountOther: string;
  readonly closedCountOne: string;
  readonly closedCountOther: string;
  /** Called "updated" on the page, since the city only says when it updated a rink */
  readonly recentMaintenance: string;
  /** The maintenance menu's options, in order. The first one turns the filter off. */
  readonly maintenanceOptions: Readonly<Record<LastUpdatedFilter, string>>;
  /** The switch that keeps {n} rinks that the maintenance menu leaves out, since it can't tell */
  readonly includeUndatedOne: string;
  readonly includeUndatedOther: string;
  /** Shown when a search only finds rinks that the filters hide */
  readonly noMatchesWithFilters: string;
  /** Buttons that turn the filters off; {n} is the number of rinks they hide */
  readonly showHiddenOne: string;
  readonly showHiddenOther: string;
  readonly locationDenied: string;
  readonly locationUnavailable: string;
  /** {ago} is like "4 minutes ago", or justNow */
  readonly dataRefreshed: string;
  readonly justNow: string;
  /** The warnings above the list. The city's site is only mentioned if it is the reason. */
  readonly mayBeOutdated: string;
  /** The same for only one source, like a city: {name} */
  readonly sourceMayBeOutdated: string;
  readonly cantLoadRinks: string;
  readonly cantReachCity: string;
  readonly lastRefreshed: string;
  readonly rinksWillAppear: string;
}

const translations: Record<Language, ClientTranslations> = {
  fr: {
    locale: "fr-CA",
    homePath: "/fr",
    parkPath: "/fr/patinoires/{city}/{park}",
    siteTitle: "Patinou : conditions des patinoires extérieures à Montréal",
    parkTitle: "{name} : patinoire extérieure et conditions de glace | Patinou",
    statusOpen: "Ouverte",
    statusClosed: "Fermée",
    today: "aujourd'hui",
    yesterday: "hier",
    directions: "Itinéraire",
    cityPage: "Page de la Ville",
    allRinks: "Patinoires",
    statusUpdated: "Statut mis à jour par la Ville {when}",
    statusUpdatedOn: "Statut mis à jour par la Ville le {when}",
    notUpdatedSince: "Aucune mise à jour du statut depuis le {when}",
    updateTimeUnknown: "Heure de mise à jour du statut inconnue",
    nearbyRinks: "Patinoires à proximité",
    distanceFromHere: "{distance} d'ici",
    shownOfTotal: "{shown} sur {total} patinoires",
    openCountOne: "{n} ouverte",
    openCountOther: "{n} ouvertes",
    closedCountOne: "{n} fermée",
    closedCountOther: "{n} fermées",
    recentMaintenance: "Mises à jour récemment",
    maintenanceOptions: {
      all: "N'importe quand",
      "4h": "Mises à jour il y a moins de 4 h",
      today: "Mises à jour aujourd'hui",
      yesterday: "Mises à jour depuis hier",
      "7d": "Mises à jour il y a moins de 7 jours",
    },
    includeUndatedOne: "Inclure {n} patinoire sans heure de mise à jour",
    includeUndatedOther: "Inclure {n} patinoires sans heure de mise à jour",
    noMatchesWithFilters: "Aucun résultat avec vos filtres.",
    showHiddenOne: "Afficher {n} patinoire masquée",
    showHiddenOther: "Afficher {n} patinoires masquées",
    locationDenied:
      "L'accès à votre position est bloqué. Autorisez-le dans les paramètres de votre navigateur.",
    locationUnavailable: "Impossible de trouver votre position.",
    dataRefreshed: "Données actualisées {ago}",
    justNow: "à l'instant",
    mayBeOutdated: "Ces conditions pourraient ne plus être à jour.",
    sourceMayBeOutdated: "Les conditions à {name} pourraient ne plus être à jour.",
    cantLoadRinks: "Impossible de charger les patinoires pour le moment.",
    cantReachCity: "Nous n'arrivons pas à joindre le site de la Ville.",
    lastRefreshed: "Dernière actualisation {ago}.",
    rinksWillAppear: "Elles s'afficheront ici dès que possible.",
  },
  en: {
    locale: "en-CA",
    homePath: "/en",
    parkPath: "/en/rinks/{city}/{park}",
    siteTitle: "Patinou: Montreal Outdoor Skating Rinks & Ice Conditions",
    parkTitle: "{name}: Outdoor Skating Rink & Ice Conditions | Patinou",
    statusOpen: "Open",
    statusClosed: "Closed",
    today: "today",
    yesterday: "yesterday",
    directions: "Directions",
    cityPage: "City page",
    allRinks: "All rinks",
    statusUpdated: "Status updated by the city {when}",
    statusUpdatedOn: "Status updated by the city on {when}",
    notUpdatedSince: "Status not updated since {when}",
    updateTimeUnknown: "Status update time unknown",
    nearbyRinks: "Rinks near {name}",
    distanceFromHere: "{distance} from here",
    shownOfTotal: "{shown} of {total} rinks",
    openCountOne: "{n} open",
    openCountOther: "{n} open",
    closedCountOne: "{n} closed",
    closedCountOther: "{n} closed",
    recentMaintenance: "Recently updated",
    maintenanceOptions: {
      all: "Any time",
      "4h": "Updated in last 4 h",
      today: "Updated today",
      yesterday: "Updated since yesterday",
      "7d": "Updated in last 7 days",
    },
    includeUndatedOne: "Include {n} rink with no update time",
    includeUndatedOther: "Include {n} rinks with no update time",
    noMatchesWithFilters: "No matches with your filters on.",
    showHiddenOne: "Show {n} hidden rink",
    showHiddenOther: "Show {n} hidden rinks",
    locationDenied: "Location access is blocked. Allow it in your browser's settings.",
    locationUnavailable: "Couldn't find your location.",
    dataRefreshed: "Data refreshed {ago}",
    justNow: "just now",
    mayBeOutdated: "These conditions may be out of date.",
    sourceMayBeOutdated: "{name}'s rinks may be out of date.",
    cantLoadRinks: "We can't load the rinks right now.",
    cantReachCity: "We can't reach the city's site.",
    lastRefreshed: "Last refreshed {ago}.",
    rinksWillAppear: "They'll appear here as soon as we can.",
  },
};

export function getClientTranslations(lang: Language): ClientTranslations {
  return translations[lang];
}

export function getCurrentLanguage(): Language {
  // @ts-expect-error - window.__LANG__ is set by server
  const lang = window.__LANG__;
  return lang === "en" || lang === "fr" ? lang : "fr";
}
