/**
 * Reads the rinks of Dorval. Its page about winter facilities has a card for each, with "Open" or "Closed",
 * but never says when it was updated.
 */

import { parse } from "node-html-parser";
import type { RinksByLanguage } from "../services/rinkStore.js";
import type { Rink } from "../types/rink.js";
import { cleanText, fetchRinksPage, logToCheck } from "./cityPage.js";

const SITE_URL = "https://www.ville.dorval.qc.ca";

type Language = "en" | "fr";
type Texts = Readonly<Record<Language, string>>;

/** The city's page about its rinks in each language */
export const DORVAL_URLS: Texts = {
  en: `${SITE_URL}/en/leisure-and-culture/sport-and-leisure-activities/winter-facilities-conditions`,
  fr: `${SITE_URL}/fr/loisirs-et-culture/activites-de-sports-et-de-loisirs/etat-des-installations-hivernales`,
};

/** The French words can be on the English page too */
const OPEN = ["open", "ouvert", "ouverte"];
const CLOSED = ["closed", "fermé", "fermée"];

/** What the city's titles say besides the park's name */
const OUTDOOR_RINK: Texts = { en: "Outdoor Ice Rink", fr: "Patinoire extérieure" };
const ICE_SURFACE: Texts = { en: "Ice surface", fr: "Aire de glace" };

/** How the ID of every card starts. The rest is in links to it. */
const CARD_ID = "accordion-";

interface Place {
  /** How links to its card on the city's page end */
  readonly anchor: Texts;
  readonly name: Texts;
  readonly address: Texts;
  readonly type: Texts;
  /** How its address on our site ends */
  readonly pageName: Texts;
  readonly lat: number;
  readonly lng: number;
}

const COVERED_RINK: Texts = {
  en: "Refrigerated Covered Rink",
  fr: "Patinoire réfrigérée couverte",
};

/**
 * The places, checked by hand on 2026-12-30: every position is inside the park on OpenStreetMap, or for the
 * covered rink, right in front of it on Google Maps. The city's page has no positions.
 */
const PLACES: readonly Place[] = [
  {
    anchor: { en: "refrigerated-covered-rink", fr: "patinoire-refrigeree-couverte" },
    name: COVERED_RINK,
    address: { en: "1440 Dawson Avenue", fr: "1440, avenue Dawson" },
    type: COVERED_RINK,
    pageName: { en: "refrigerated-covered-rink", fr: "patinoire-refrigeree-couverte" },
    ...{ lat: 45.44096, lng: -73.75786 }, // Where the road reaches it, for the directions
  },
  {
    anchor: {
      en: "outdoor-ice-rink-parkfield-avenue",
      fr: "patinoire-exterieure-avenue-parkfield",
    },
    name: {
      en: "Surrey Aquatic and Community Centre",
      fr: "Centre aquatique et communautaire Surrey",
    },
    address: { en: "1945 Parkfield Avenue", fr: "1945, avenue Parkfield" },
    type: OUTDOOR_RINK,
    pageName: {
      en: "surrey-aquatic-and-community-centre",
      fr: "centre-aquatique-et-communautaire-surrey",
    },
    ...{ lat: 45.4542, lng: -73.7727 },
  },
  {
    anchor: { en: "outdoor-ice-rink-stream-avenue", fr: "patinoire-exterieure-avenue-stream" },
    name: { en: "Courtland Park", fr: "Parc Courtland" },
    address: { en: "291 Stream Avenue", fr: "291, avenue Stream" },
    type: OUTDOOR_RINK,
    pageName: { en: "courtland-park", fr: "parc-courtland" },
    ...{ lat: 45.4444, lng: -73.7668 },
  },
  {
    anchor: {
      en: "outdoor-ice-rink-st-charles-avenue",
      fr: "patinoire-exterieure-avenue-st-charles",
    },
    name: { en: "Saint-Charles Park", fr: "Parc Saint-Charles" },
    address: { en: "88 Saint-Charles Avenue", fr: "88, avenue Saint-Charles" },
    type: OUTDOOR_RINK,
    pageName: { en: "saint-charles-park", fr: "parc-saint-charles" },
    ...{ lat: 45.4398, lng: -73.72913 },
  },
  {
    anchor: { en: "ice-surface", fr: "aire-de-glace" },
    name: { en: "Pine Beach Park", fr: "Parc Pine Beach" },
    address: {
      en: "Lakeshore Drive / Pine Beach Boulevard",
      fr: "Chemin du Bord-du-Lac / boulevard Pine Beach",
    },
    type: ICE_SURFACE,
    pageName: { en: "pine-beach-park", fr: "parc-pine-beach" },
    ...{ lat: 45.4397, lng: -73.7611 },
  },
  {
    anchor: { en: "ice-surface-arboretum", fr: "aire-de-glace-arboretum" },
    name: { en: "Arboretum Trail", fr: "Sentier de l'Arboretum" },
    address: { en: "1335 Lakeshore Drive", fr: "1335, chemin du Bord-du-Lac" },
    type: ICE_SURFACE,
    pageName: { en: "arboretum-trail", fr: "sentier-de-l-arboretum" },
    ...{ lat: 45.44, lng: -73.756 }, // Between the library and the community centre
  },
];

/** What the city's page says about a rink */
interface Card {
  readonly anchor: string;
  readonly title: string;
  readonly status: string;
}

/**
 * Reads the cards of one page's rinks, but not those of its snow hills and trails. Throws if the page isn't
 * like it was when this was written, rather than show what may be wrong.
 */
function parsePage(html: string): readonly Card[] {
  const section = parse(html)
    .querySelectorAll("section")
    .find((element) =>
      /rink|patinoire/i.test(element.querySelector(".c-section-header__title")?.textContent ?? "")
    );
  const cards = (section?.querySelectorAll(".c-rubric-card") ?? []).map((card): Card => ({
    anchor: card.id.startsWith(CARD_ID) ? card.id.slice(CARD_ID.length) : "",
    title: cleanText(card.querySelector(".c-rubric-card__title")?.textContent),
    status: cleanText(card.querySelector(".c-state__title")?.textContent),
  }));
  if (cards.length === 0) {
    throw new Error("Can't find the rinks on Dorval's page");
  }
  const unclear = cards.find(({ anchor, title, status }) => !anchor || !title || !status);
  if (unclear) {
    throw new Error(`Can't read a rink on Dorval's page: ${JSON.stringify(unclear)}`);
  }
  return cards;
}

function isOneOf(status: string, words: readonly string[]): boolean {
  return words.includes(status.toLowerCase());
}

/**
 * Makes a rink from its card. New places keep the city's title, and are only in the list, since the city
 * doesn't say where they are.
 */
function makeRink({ anchor, title, status }: Card, lang: Language): Rink {
  const place = PLACES.find((known) => known.anchor[lang] === anchor);
  return {
    type: place?.type[lang] ?? title,
    iceStatus: status,
    lastUpdatedRaw: "",
    lastUpdated: null,
    isOpen: isOneOf(status, OPEN),
    name: place?.name[lang] ?? title,
    hyperlink: `${DORVAL_URLS[lang]}#${anchor}`,
    address: place?.address[lang] ?? "",
    city: "Dorval",
    source: "dorval",
    ...(place ? { pageName: place.pageName[lang], lat: place.lat, lng: place.lng } : {}),
  };
}

/**
 * Logs what someone has to look at: new places, statuses that we don't know, and rinks that are open in
 * one language and closed in the other.
 */
function logSurprises(pages: Readonly<Record<Language, readonly Card[]>>): void {
  for (const lang of ["en", "fr"] as const) {
    for (const { anchor, title, status } of pages[lang]) {
      if (!PLACES.some((known) => known.anchor[lang] === anchor)) {
        logToCheck(
          `Dorval has a new place, which is not on the map: "${title}" ${DORVAL_URLS[lang]}#${anchor}`
        );
      }
      if (!isOneOf(status, OPEN) && !isOneOf(status, CLOSED)) {
        logToCheck(`Dorval has a new status, which counts as closed: "${status}"`);
      }
    }
  }
  for (const { anchor, name } of PLACES) {
    const [en, fr] = (["en", "fr"] as const).map(
      (lang) => pages[lang].find((card) => card.anchor === anchor[lang])?.status
    );
    if (en && fr && isOneOf(en, OPEN) !== isOneOf(fr, OPEN)) {
      logToCheck(`Dorval's pages don't agree about ${name.en}: "${en}" and "${fr}"`);
    }
  }
}

/**
 * Fetches Dorval's rinks in both languages, each from its own page. Throws a CityUnreachableError if its
 * site can't be reached, or another error if its pages can't be understood.
 */
export async function getDorvalRinks(): Promise<RinksByLanguage> {
  const read = async (url: string): Promise<readonly Card[]> =>
    parsePage(await fetchRinksPage(url));
  const [en, fr] = await Promise.all([read(DORVAL_URLS.en), read(DORVAL_URLS.fr)]);
  console.info(`[FETCH] Read ${en.length} rinks of Dorval`);
  logSurprises({ en, fr });
  return {
    en: en.map((card) => makeRink(card, "en")),
    fr: fr.map((card) => makeRink(card, "fr")),
  };
}
