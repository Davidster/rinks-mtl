export type Language = "en" | "fr";

export interface ClientTranslations {
  /** BCP 47 locale for dates and times */
  readonly locale: string;
  readonly statusOpen: string;
  readonly statusClosed: string;
  /** Lowercase; capitalized where it starts a line */
  readonly today: string;
  readonly yesterday: string;
  /** Followed by when, e.g. "Updated today 10:06 a.m." */
  readonly updated: string;
  readonly directions: string;
  readonly cityPage: string;
  /** {n} is the number of rinks */
  readonly rinksCount: string;
  /** {shown} rinks match the filters out of {total} */
  readonly shownOfTotal: string;
  readonly openCountOne: string;
  readonly openCountOther: string;
  /** Shown when a search only finds rinks that the filters hide */
  readonly noMatchesWithFilters: string;
  /** Buttons that turn the filters off; {n} is the number of rinks they hide */
  readonly showHiddenOne: string;
  readonly showHiddenOther: string;
  readonly noRinkInfo: string;
  readonly unknown: string;
  readonly locationDenied: string;
  readonly locationUnavailable: string;
}

const translations: Record<Language, ClientTranslations> = {
  fr: {
    locale: "fr-CA",
    statusOpen: "Ouvert",
    statusClosed: "Fermé",
    today: "aujourd'hui",
    yesterday: "hier",
    updated: "Mis à jour",
    directions: "Itinéraire",
    cityPage: "Page de la Ville",
    rinksCount: "{n} patinoires",
    shownOfTotal: "{shown} sur {total} patinoires",
    openCountOne: "{n} ouverte",
    openCountOther: "{n} ouvertes",
    noMatchesWithFilters: "Aucun résultat avec vos filtres.",
    showHiddenOne: "Afficher {n} patinoire masquée",
    showHiddenOther: "Afficher {n} patinoires masquées",
    noRinkInfo: "Aucune information sur la patinoire disponible.",
    unknown: "Inconnu",
    locationDenied:
      "L'accès à votre position est bloqué. Autorisez-le dans les paramètres de votre navigateur.",
    locationUnavailable: "Impossible de trouver votre position.",
  },
  en: {
    locale: "en-CA",
    statusOpen: "Open",
    statusClosed: "Closed",
    today: "today",
    yesterday: "yesterday",
    updated: "Updated",
    directions: "Directions",
    cityPage: "City page",
    rinksCount: "{n} rinks",
    shownOfTotal: "{shown} of {total} rinks",
    openCountOne: "{n} open",
    openCountOther: "{n} open",
    noMatchesWithFilters: "No matches with your filters on.",
    showHiddenOne: "Show {n} hidden rink",
    showHiddenOther: "Show {n} hidden rinks",
    noRinkInfo: "No rink information available.",
    unknown: "Unknown",
    locationDenied: "Location access is blocked. Allow it in your browser's settings.",
    locationUnavailable: "Couldn't find your location.",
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
