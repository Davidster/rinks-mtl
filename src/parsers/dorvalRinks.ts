/**
 * Reads the rinks of Dorval. Its page about winter facilities has a card for each, with "Open" or "Closed",
 * but never says when it was updated.
 */

import { parse } from "node-html-parser";
import type { RinksByLanguage } from "../services/rinkStore.js";
import type { Rink } from "../types/rink.js";
import { cleanText, fetchCityPage, fetchRinksPage, logToCheck } from "./cityPage.js";

const SITE_URL = "https://www.ville.dorval.qc.ca";

type Language = "en" | "fr";
type Texts = Readonly<Record<Language, string>>;

/** The city's page about its rinks in each language */
export const DORVAL_URLS: Texts = {
  en: `${SITE_URL}/en/leisure-and-culture/sport-and-leisure-activities/winter-facilities-conditions`,
  fr: `${SITE_URL}/fr/loisirs-et-culture/activites-de-sports-et-de-loisirs/etat-des-installations-hivernales`,
};

/**
 * What the city's interactive map loads: every place on it, with its position. Without the cookie that the
 * English map sets, the names are French. A rink's "slug" there is the anchor of its card.
 */
export const DORVAL_MAP_URL = `${SITE_URL}/api/v1/pois`;

const MAP_TIME_LIMIT_MS = 10 * 1000;

/** A place in that file. Those without a position have null instead of the numbers. */
const MAP_PLACE = /"slug":"([\w-]+)","position":\{"lat":(-?[\d.]+),"lng":(-?[\d.]+)\}/g;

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
 * The places, checked by hand on 2026-12-30. The positions are from the city's map, and inside the parks on
 * OpenStreetMap. Only the covered rink's is ours, since the city's was on the street, 110 m away.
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
    ...{ lat: 45.45357, lng: -73.7729 },
  },
  {
    anchor: { en: "outdoor-ice-rink-stream-avenue", fr: "patinoire-exterieure-avenue-stream" },
    name: { en: "Courtland Park", fr: "Parc Courtland" },
    address: { en: "291 Stream Avenue", fr: "291, avenue Stream" },
    type: OUTDOOR_RINK,
    pageName: { en: "courtland-park", fr: "parc-courtland" },
    ...{ lat: 45.44432, lng: -73.76765 },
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
    ...{ lat: 45.43928, lng: -73.72919 },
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
    ...{ lat: 45.44023, lng: -73.76164 },
  },
  {
    anchor: { en: "ice-surface-arboretum", fr: "aire-de-glace-arboretum" },
    name: { en: "Arboretum Trail", fr: "Sentier de l'Arboretum" },
    address: { en: "1335 Lakeshore Drive", fr: "1335, chemin du Bord-du-Lac" },
    type: ICE_SURFACE,
    pageName: { en: "arboretum-trail", fr: "sentier-de-l-arboretum" },
    ...{ lat: 45.43989, lng: -73.75457 }, // The community centre at that address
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

type Position = Pick<Place, "lat" | "lng">;

function findPlace(anchor: string, lang: Language): Place | undefined {
  return PLACES.find((place) => place.anchor[lang] === anchor);
}

/**
 * Gets the positions on the city's map, by their French anchor. Empty if that fails, since the rinks are
 * worth showing without it.
 */
async function getMapPositions(): Promise<ReadonlyMap<string, Position>> {
  try {
    const places = await fetchCityPage(DORVAL_MAP_URL, AbortSignal.timeout(MAP_TIME_LIMIT_MS));
    return new Map(
      [...places.matchAll(MAP_PLACE)].map(([, anchor = "", lat, lng]) => [
        anchor,
        { lat: Number(lat), lng: Number(lng) },
      ])
    );
  } catch (error) {
    console.error("[FETCH] Can't read Dorval's map:", error);
    return new Map();
  }
}

/**
 * Finds where new places are, and logs them until someone checks them and adds them to PLACES. The map only
 * has the French anchors, so the English page's first new place is the French one's first, and so on.
 * @returns The positions by anchor in each language, without those that the map doesn't have
 */
async function getNewPositions(
  pages: Readonly<Record<Language, readonly Card[]>>
): Promise<Readonly<Record<Language, ReadonlyMap<string, Position>>>> {
  const positions = { en: new Map<string, Position>(), fr: new Map<string, Position>() };
  const getNew = (lang: Language): readonly Card[] =>
    pages[lang].filter(({ anchor }) => !findPlace(anchor, lang));
  const newCards = { en: getNew("en"), fr: getNew("fr") };
  if (newCards.en.length === 0 && newCards.fr.length === 0) {
    return positions;
  }

  const onMap = await getMapPositions();
  const isSame = newCards.en.length === newCards.fr.length;
  for (const lang of ["fr", "en"] as const) {
    newCards[lang].forEach(({ anchor, title }, index) => {
      const frenchAnchor = lang === "fr" ? anchor : isSame ? newCards.fr[index]?.anchor : undefined;
      const position = onMap.get(frenchAnchor ?? "");
      if (position) {
        positions[lang].set(anchor, position);
      }
      const where = position ? "where the city's map says" : "not on the map";
      logToCheck(
        `Dorval has a new place, which is ${where}: "${title}" ${DORVAL_URLS[lang]}#${anchor}`
      );
    });
  }
  return positions;
}

/**
 * Makes a rink from its card. New places keep the city's title. They are only in the list if we don't know
 * where they are.
 */
function makeRink(
  { anchor, title, status }: Card,
  newPositions: ReadonlyMap<string, Position>,
  lang: Language
): Rink {
  const place = findPlace(anchor, lang);
  const { lat, lng } = place ?? newPositions.get(anchor) ?? {};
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
    pageName: place?.pageName[lang] ?? anchor,
    ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
  };
}

/**
 * Logs the statuses that someone has to look at: those that we don't know, and rinks that are open in one
 * language and closed in the other.
 */
function logOddStatuses(pages: Readonly<Record<Language, readonly Card[]>>): void {
  for (const lang of ["en", "fr"] as const) {
    for (const { status } of pages[lang]) {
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
  logOddStatuses({ en, fr });
  const newPositions = await getNewPositions({ en, fr });
  return {
    en: en.map((card) => makeRink(card, newPositions.en, "en")),
    fr: fr.map((card) => makeRink(card, newPositions.fr, "fr")),
  };
}
