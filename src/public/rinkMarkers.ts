/**
 * How rinks look on the map: a dot on the exact spot, green or gray, with "Open" or "Closed" written
 * next to it like the map's own labels. The dots always show; words only do where there is room.
 */

import { isDarkPage } from "./colorScheme.js";
import { toPixels } from "./mapGeometry.js";
import { escapeHtml } from "./rinkText.js";

// The page's styles have the same dot colors (see --open-dot in pages/home.ts)
const LIGHT_COLORS = {
  open: { dot: "#12813c", word: "#0f6a31", name: "#0b5226" },
  closed: { dot: "#747c84", word: "#59626a", name: "#2c3e50" },
  pin: "#fff",
  pinShadow: "#141e28",
  pinShadowOpacity: 0.1, // Of each of its layers
  // Mostly below the dots, since a shadow all around them looked dirty on the light map
  dotShadow: { color: "#22303a", opacity: 0.05, layers: 8, from: -1.5, to: 1.6, down: 1.6 },
  hasGaps: true,
  halo: "#fff",
  haloOpacity: 0.65, // Lets the map show through a bit
};
// Open rinks are the brightest on the dark map. Closed ones are less so, but still easy to see. The halo around words has the
// color of the map's land.
const DARK_COLORS: typeof LIGHT_COLORS = {
  open: { dot: "#35cc74", word: "#5bd68c", name: "#5bd68c" },
  closed: { dot: "#8a9ba8", word: "#a3b3be", name: "#a3b3be" },
  pin: "#37505f",
  pinShadow: "#0b1318",
  pinShadowOpacity: 0.2,
  dotShadow: { color: "#060c10", opacity: 0.22, layers: 3, from: 0.75, to: 2.75, down: 1 },
  hasGaps: false, // The shadow is enough to tell apart dots that touch
  halo: "#1b272f",
  haloOpacity: 0.85,
};

function getColors(): typeof LIGHT_COLORS {
  return isDarkPage() ? DARK_COLORS : LIGHT_COLORS;
}

const FONT_SIZE = 12;
const FONT_WEIGHT = 500;
const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const WORD_HEIGHT = 16;
// Clear space that a word needs around it, since the same word all over the map is just noise
const WORD_SPACING = 32;
const WORD_GAP = 3; // Between a dot and its word
const HALO_WIDTH = 2; // Outline around the letters, in the map's color

// Further out, words on the many closed rinks would drown out the open ones
const MIN_CLOSED_WORDS_ZOOM = 14;
// If fewer of the open rinks than this have room for their word, none of them get one. Otherwise the
// ones that do would look special, when they only have fewer neighbors.
const MIN_SHARE_WITH_WORDS = 0.75;

const DOT_MARGIN = 1; // Clear space around a dot, which counts as a part of it
const SHADOW_SPACE = 3; // How far a dot's shadow can go past that
const GAP_WIDTH = 1.8; // Between two dots that touch, where there are gaps

// The selected place's pin: a drop around its dot, with its tip on the exact spot
const PIN = { radius: 17, dotRadius: 11.5, centerHeight: 28, margin: 6 };
// The name next to the pin, which wraps so that it fits next to a pin in the middle of a small phone
const NAME = {
  fontSize: 14,
  fontWeight: 600,
  lineHeight: 17,
  maxWidth: 134,
  gap: 5,
  haloWidth: 2.5,
};
/** How far up from its spot a pin goes */
export const PIN_HEIGHT = PIN.centerHeight + PIN.radius;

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
  /** Radius of the dot, with the clear space around it */
  readonly radius: number;
  /** How far from its middle the dots under it are cut off, so that they don't look like one. 0 if they aren't. */
  readonly gapRadius: number;
  /** How far the middle of the dot is above the place itself: 0, except in a pin */
  readonly height: number;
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
 * Gets how far a point is from a place's dot, pin or word, in pixels: 0 if it's on one of them.
 * @param point - Where it is from the place itself
 */
export function getDistanceToLook(
  { radius, height, wordBox }: MarkerLook,
  { x, y }: { readonly x: number; readonly y: number }
): number {
  const toCircle = Math.max(0, Math.hypot(x, y + height) - radius);
  // A pin also has a point, below its circle
  const toDot = Math.min(toCircle, Math.hypot(x, y - Math.min(0, Math.max(-height, y))));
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
 * Gets the radius of a place's dot, with the clear space around it. Dots are smaller when zoomed out, so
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
    width = measureText(word, FONT_SIZE, FONT_WEIGHT) + HALO_WIDTH;
    wordWidths.set(word, width);
  }
  return width;
}

function measureText(text: string, fontSize: number, fontWeight: number): number {
  const context = document.createElement("canvas").getContext("2d");
  if (context) {
    context.font = `${fontWeight} ${fontSize}px ${FONT_FAMILY}`;
  }
  return Math.ceil(context?.measureText(text).width ?? text.length * fontSize * 0.6);
}

const lookCache = new Map<string, MarkerLook>();

/**
 * Draws a dot and its word, if it has one, as a single icon. Places that look the same share it.
 */
function getMarkerLook(level: number, isOpen: boolean, word: string, side: WordSide): MarkerLook {
  const radius = getDotRadius(level, isOpen);
  const key = `${radius}|${word}|${side}|${isDarkPage()}`;
  let look = lookCache.get(key);
  if (!look) {
    const { dotShadow, hasGaps, halo, haloOpacity, ...statusColors } = getColors();
    const colors = isOpen ? statusColors.open : statusColors.closed;
    const dotRadius = radius - DOT_MARGIN;
    const dotSpace = radius + SHADOW_SPACE;
    const wordSpace = radius + WORD_GAP + measureWord(word);
    const x = side === "left" ? wordSpace : dotSpace;
    const y = dotSpace;
    const width = x + (side === "right" ? wordSpace : dotSpace);
    const height = 2 * dotSpace;

    const wordX = side === "left" ? x - radius - WORD_GAP : x + radius + WORD_GAP;
    const wordSvg = side
      ? `<text x="${wordX}" y="${y + FONT_SIZE * 0.35}" text-anchor="${side === "left" ? "end" : "start"}" font-family="${FONT_FAMILY}" font-size="${FONT_SIZE}" font-weight="${FONT_WEIGHT}" fill="${colors.word}" stroke="${halo}" stroke-opacity="${haloOpacity}" stroke-width="${2 * HALO_WIDTH}" stroke-linejoin="round" paint-order="stroke">${word}</text>`
      : "";
    // A shadow made of faint circles, since not every browser blurs the pictures that it draws
    const { color, opacity, layers, from, to, down } = dotShadow;
    const shadow = Array.from({ length: layers }, (_, layer) => {
      const layerRadius = dotRadius + from + ((to - from) * layer) / (layers - 1);
      return `<circle cx="${x}" cy="${y + down}" r="${layerRadius.toFixed(2)}" fill="${color}" fill-opacity="${opacity}"/>`;
    }).join("");
    // Drawn at three times its size, so that it stays sharp on phones
    const svg = `<svg width="${3 * width}" height="${3 * height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${shadow}<circle cx="${x}" cy="${y}" r="${dotRadius}" fill="${colors.dot}"/>${wordSvg}</svg>`;

    look = {
      icon: {
        url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
        scaledSize: new google.maps.Size(width, height),
        anchor: new google.maps.Point(x, y),
      },
      radius,
      gapRadius: hasGaps ? dotRadius + GAP_WIDTH : 0,
      height: 0,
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

/**
 * Marks a place with a pin and its name. The name goes on the side where it covers the fewest dots,
 * and replaces the words that it would cover.
 * @param looks - How the places look otherwise
 * @param selectedIndex - Which of the places to mark
 */
export function getSelectedLooks(
  looks: readonly MarkerLook[],
  places: readonly RinkPlace[],
  selectedIndex: number,
  level: number,
  name: string
): MarkerLook[] {
  const selected = places[selectedIndex];
  if (!selected) {
    return [...looks];
  }
  const middle = toPixels(selected.position, level);
  const others = places.flatMap(({ position }, index) => {
    const look = looks[index];
    if (index === selectedIndex || !look) {
      return [];
    }
    const { x, y } = toPixels(position, level);
    return [{ index, look, x: x - middle.x, y: y - middle.y }];
  });
  const countCovered = ({ wordBox }: MarkerLook): number =>
    others.filter(({ look: { radius }, x, y }) => {
      const dot = { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
      return wordBox && overlap(wordBox, dot);
    }).length;
  const right = getPinLook(selected.isOpen, name, "right");
  const left = getPinLook(selected.isOpen, name, "left");
  const pin = countCovered(left) < countCovered(right) ? left : right;

  const newLooks = [...looks];
  newLooks[selectedIndex] = pin;
  for (const { index, look, x, y } of others) {
    const word = look.wordBox && {
      left: x + look.wordBox.left,
      right: x + look.wordBox.right,
      top: y + look.wordBox.top,
      bottom: y + look.wordBox.bottom,
    };
    if (word && pin.wordBox && overlap(word, pin.wordBox)) {
      newLooks[index] = getMarkerLook(level, places[index]?.isOpen ?? false, "", null);
    }
  }
  return newLooks;
}

/**
 * Splits a name into lines that are short enough to go next to a pin.
 */
function wrapName(name: string): readonly string[] {
  const lines: string[] = [];
  // Hyphens can end a line too, since some names are long: "Georges-Saint-Pierre"
  for (const part of name.match(/[^ -]*[ -]+|[^ -]+/g) ?? [name]) {
    const last = lines.at(-1);
    if (last !== undefined && measureName((last + part).trim()) <= NAME.maxWidth) {
      lines[lines.length - 1] = last + part;
    } else {
      lines.push(part);
    }
  }
  return lines.map((line) => line.trim());
}

function measureName(text: string): number {
  return measureText(text, NAME.fontSize, NAME.fontWeight);
}

/**
 * Gets how the selected place looks, at any zoom level: a pin with its dot in it, and its name.
 * @param side - Which side of the pin the name is on
 */
export function getPinLook(isOpen: boolean, name: string, side: "left" | "right"): MarkerLook {
  const { radius, dotRadius, centerHeight, margin } = PIN;
  const lines = wrapName(name);
  const nameWidth = Math.max(...lines.map(measureName));
  const nameHeight = lines.length * NAME.lineHeight;
  const pinSpace = radius + margin;
  const nameSpace = radius + NAME.gap + nameWidth + NAME.haloWidth;
  // Long names can go higher or lower than the pin
  const above = Math.max(PIN_HEIGHT + margin, centerHeight + nameHeight / 2 + NAME.haloWidth);
  const below = Math.max(margin, nameHeight / 2 - centerHeight + NAME.haloWidth);
  const width = Math.ceil(pinSpace + nameSpace);
  const height = Math.ceil(above + below);
  const x = side === "right" ? pinSpace : width - pinSpace;
  const y = above; // Where the tip is

  // The straight sides touch the circle where they leave it
  const sin = radius / centerHeight;
  const sideX = radius * Math.sqrt(1 - sin * sin);
  const sideY = y - centerHeight + radius * sin;
  const drop = `M${x} ${y}L${x - sideX} ${sideY}A${radius} ${radius} 0 1 1 ${x + sideX} ${sideY}Z`;
  const { pin, pinShadow, pinShadowOpacity, halo, haloOpacity, ...statusColors } = getColors();
  const colors = isOpen ? statusColors.open : statusColors.closed;
  // A shadow made of wide outlines, since not every browser blurs the pictures that it draws
  const shadow = [7, 5, 3]
    .map(
      (strokeWidth) =>
        `<path d="${drop}" transform="translate(0 1.5)" fill="none" stroke="${pinShadow}" stroke-opacity="${pinShadowOpacity}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`
    )
    .join("");
  const toName = side === "right" ? radius + NAME.gap : -radius - NAME.gap;
  const firstLineY = y - centerHeight - ((lines.length - 1) * NAME.lineHeight) / 2;
  const nameSvg = lines
    .map(
      (line, index) =>
        `<tspan x="${x + toName}" y="${firstLineY + index * NAME.lineHeight + NAME.fontSize * 0.35}">${escapeHtml(line)}</tspan>`
    )
    .join("");
  const svg = `<svg width="${3 * width}" height="${3 * height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${shadow}<path d="${drop}" fill="${pin}"/><circle cx="${x}" cy="${y - centerHeight}" r="${dotRadius}" fill="${colors.dot}"/><text text-anchor="${side === "right" ? "start" : "end"}" font-family="${FONT_FAMILY}" font-size="${NAME.fontSize}" font-weight="${NAME.fontWeight}" fill="${colors.name}" stroke="${halo}" stroke-opacity="${haloOpacity}" stroke-width="${2 * NAME.haloWidth}" stroke-linejoin="round" paint-order="stroke">${nameSvg}</text></svg>`;
  return {
    icon: {
      url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
      scaledSize: new google.maps.Size(width, height),
      anchor: new google.maps.Point(x, y),
    },
    radius,
    gapRadius: 0,
    height: centerHeight,
    wordBox: {
      left: side === "right" ? radius : -radius - NAME.gap - nameWidth,
      right: side === "right" ? radius + NAME.gap + nameWidth : -radius,
      top: -centerHeight - nameHeight / 2,
      bottom: -centerHeight + nameHeight / 2,
    },
  };
}
