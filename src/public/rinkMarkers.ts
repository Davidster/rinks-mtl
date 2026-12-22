/**
 * How rinks look on the map: a dot on the exact spot, green or gray, with "Open" or "Closed" written
 * next to it like the map's own labels. The dots always show; words only do where there is room.
 */

import { toPixels } from "./mapGeometry.js";

// The page's styles have the same dot colors (see .status-dot in pages/home.ts)
const OPEN_COLORS = { dot: "#12813c", word: "#0f6a31" };
const CLOSED_COLORS = { dot: "#747c84", word: "#59626a" };

const FONT_SIZE = 12;
const FONT_WEIGHT = 500;
const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const WORD_HEIGHT = 16;
// Clear space that a word needs around it, since the same word all over the map is just noise
const WORD_SPACING = 32;
const WORD_GAP = 3; // Between a dot and its word
const HALO_WIDTH = 2; // White outline around the letters
const HALO_OPACITY = 0.65; // Lets the map show through a bit

// Further out, words on the many closed rinks would drown out the open ones
const MIN_CLOSED_WORDS_ZOOM = 14;
// If fewer of the open rinks than this have room for their word, none of them get one. Otherwise the
// ones that do would look special, when they only have fewer neighbors.
const MIN_SHARE_WITH_WORDS = 0.75;

const MIN_ICON_SIZE = 24; // Leaves space around small dots to tap

/** A place with one or more rinks */
export interface RinkPlace {
  readonly position: google.maps.LatLngLiteral;
  /** Whether any of its rinks is open */
  readonly isOpen: boolean;
}

/** The words to write next to dots, in the page's language */
export interface StatusWords {
  readonly open: string;
  readonly closed: string;
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface MarkerIcon extends google.maps.Icon {
  readonly anchor: google.maps.Point;
  readonly scaledSize: google.maps.Size;
}

/** How a place is drawn, which depends on the zoom level and on the other places */
export interface MarkerLook {
  readonly icon: MarkerIcon;
  /** Radius of the dot, with its white outline */
  readonly radius: number;
  /** Where the word is from the place itself, if it has one */
  readonly wordBox: Box | null;
}

type WordSide = "left" | "right" | null;

/**
 * Gets how each place looks at a whole zoom level. This doesn't depend on which part of the map is
 * on screen, so words don't come and go while it is dragged. Zooming in only spreads places apart,
 * so what fits at a level also fits until the next one.
 * @param places - The most important ones first, since they get to place their word first
 */
export function getMarkerLooks(
  places: readonly RinkPlace[],
  level: number,
  words: StatusWords
): MarkerLook[] {
  const sides = placeWords(places, level, words);
  return places.map(({ isOpen }, index) =>
    getMarkerLook(level, isOpen, isOpen ? words.open : words.closed, sides[index] ?? null)
  );
}

/**
 * Gets how far a point is from a place's dot or word, in pixels: 0 if it's on one of them.
 * @param point - Where it is from the place itself
 */
export function getDistanceToLook(
  { radius, wordBox }: MarkerLook,
  { x, y }: { readonly x: number; readonly y: number }
): number {
  const toDot = Math.max(0, Math.hypot(x, y) - radius);
  if (!wordBox) {
    return toDot;
  }
  const toWord = Math.hypot(
    Math.max(wordBox.left - x, 0, x - wordBox.right),
    Math.max(wordBox.top - y, 0, y - wordBox.bottom)
  );
  return Math.min(toDot, toWord);
}

/**
 * Gets the radius of a place's dot, with its white outline. Dots are smaller when zoomed out, so
 * that crowded areas stay readable, and closed ones are always smaller than open ones.
 */
export function getDotRadius(level: number, isOpen: boolean): number {
  if (level <= 11) {
    return isOpen ? 9 : 6;
  }
  if (level <= 13) {
    return isOpen ? 9.5 : 7;
  }
  return isOpen ? 10.5 : 8;
}

/**
 * Chooses which side of its dot each place's word goes on, or null where it has no room. Words never
 * cover open rinks or each other. Those of open rinks may cover closed rinks if they have to.
 */
function placeWords(
  places: readonly RinkPlace[],
  level: number,
  words: StatusWords
): readonly WordSide[] {
  const dots = places.map(({ position, isOpen }) => {
    const { x, y } = toPixels(position, level);
    const radius = getDotRadius(level, isOpen);
    const box: Box = { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
    return { y, isOpen, box };
  });
  const sides: WordSide[] = places.map(() => null);
  const placedWords: Box[] = [];

  const placeWordsOf = (isOpen: boolean): void => {
    const width = WORD_GAP + measureWord(isOpen ? words.open : words.closed);
    dots.forEach((dot, index) => {
      if (dot.isOpen !== isOpen) {
        return;
      }
      const top = dot.y - WORD_HEIGHT / 2;
      const bottom = dot.y + WORD_HEIGHT / 2;
      const right = { left: dot.box.right, right: dot.box.right + width, top, bottom };
      const left = { left: dot.box.left - width, right: dot.box.left, top, bottom };

      let best: { side: WordSide; box: Box; closedCovered: number } | null = null;
      for (const [side, box] of [["right", right] as const, ["left", left] as const]) {
        const spaced: Box = {
          left: box.left - WORD_SPACING,
          right: box.right + WORD_SPACING,
          top: box.top - WORD_SPACING,
          bottom: box.bottom + WORD_SPACING,
        };
        const closedCovered = dots.filter(
          (other) => !other.isOpen && overlap(box, other.box)
        ).length;
        const isBlocked =
          dots.some(
            (other) => other !== dot && (other.isOpen || !isOpen) && overlap(spaced, other.box)
          ) || placedWords.some((word) => overlap(spaced, word));
        if (!isBlocked && (!best || closedCovered < best.closedCovered)) {
          best = { side, box, closedCovered };
        }
      }
      if (best) {
        sides[index] = best.side;
        placedWords.push(best.box);
      }
    });
  };

  placeWordsOf(true);
  if (placedWords.length < dots.filter((dot) => dot.isOpen).length * MIN_SHARE_WITH_WORDS) {
    sides.fill(null);
    placedWords.length = 0;
  }
  if (level >= MIN_CLOSED_WORDS_ZOOM) {
    placeWordsOf(false);
  }
  return sides;
}

function overlap(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

const wordWidths = new Map<string, number>();

/**
 * Measures a word as it is written on the map, with its outline.
 */
function measureWord(word: string): number {
  let width = wordWidths.get(word);
  if (width === undefined) {
    const context = document.createElement("canvas").getContext("2d");
    if (context) {
      context.font = `${FONT_WEIGHT} ${FONT_SIZE}px ${FONT_FAMILY}`;
    }
    const textWidth = context?.measureText(word).width ?? word.length * FONT_SIZE * 0.6;
    width = Math.ceil(textWidth) + HALO_WIDTH;
    wordWidths.set(word, width);
  }
  return width;
}

const lookCache = new Map<string, MarkerLook>();

/**
 * Draws a dot and its word, if it has one, as a single icon. Places that look the same share it.
 */
function getMarkerLook(level: number, isOpen: boolean, word: string, side: WordSide): MarkerLook {
  const radius = getDotRadius(level, isOpen);
  const key = `${radius}|${word}|${side}`;
  let look = lookCache.get(key);
  if (!look) {
    const colors = isOpen ? OPEN_COLORS : CLOSED_COLORS;
    const dotSpace = Math.max(radius, MIN_ICON_SIZE / 2);
    const wordSpace = radius + WORD_GAP + measureWord(word);
    const x = side === "left" ? wordSpace : dotSpace;
    const y = dotSpace;
    const width = x + (side === "right" ? wordSpace : dotSpace);
    const height = 2 * dotSpace;

    const wordX = side === "left" ? x - radius - WORD_GAP : x + radius + WORD_GAP;
    const wordSvg = side
      ? `<text x="${wordX}" y="${y + FONT_SIZE * 0.35}" text-anchor="${side === "left" ? "end" : "start"}" font-family="${FONT_FAMILY}" font-size="${FONT_SIZE}" font-weight="${FONT_WEIGHT}" fill="${colors.word}" stroke="#fff" stroke-opacity="${HALO_OPACITY}" stroke-width="${2 * HALO_WIDTH}" stroke-linejoin="round" paint-order="stroke">${word}</text>`
      : "";
    // Drawn at three times its size, so that it stays sharp on phones
    const svg = `<svg width="${3 * width}" height="${3 * height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><circle cx="${x}" cy="${y}" r="${radius - 1}" fill="${colors.dot}" stroke="#fff" stroke-width="2"/>${wordSvg}</svg>`;

    look = {
      icon: {
        url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
        scaledSize: new google.maps.Size(width, height),
        anchor: new google.maps.Point(x, y),
      },
      radius,
      wordBox: side && {
        left: side === "left" ? -wordSpace : radius,
        right: side === "left" ? -radius : wordSpace,
        top: -WORD_HEIGHT / 2,
        bottom: WORD_HEIGHT / 2,
      },
    };
    lookCache.set(key, look);
  }
  return look;
}
