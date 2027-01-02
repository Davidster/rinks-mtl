/**
 * How parks look on the map: a dot on the exact spot, green or gray, with a label next to it like the map's
 * own. Zoomed out, it is only "Open", next to the open ones. Close up, it is the park's name, with "Open" or
 * "Closed" as a subtitle. The dots always show; labels only do where there is room.
 */

import { isDarkPage } from "./colorScheme.js";
import { toPixels } from "./mapGeometry.js";
import { escapeHtml } from "./rinkText.js";

// The page's styles have the same dot colors (see --open-dot in pages/home.ts). "name" is next to the pin. In the labels next
// to dots, closed parks' names are as grey as "Closed", so that only the open ones stand out.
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
// Open rinks are the brightest on the dark map. Closed ones are less so, but still easy to see. The halo around text has the
// color of the map's land.
const DARK_COLORS: typeof LIGHT_COLORS = {
  open: { dot: "#35cc74", word: "#5bd68c", name: "#5bd68c" },
  closed: { dot: "#8a9ba8", word: "#8a9ba8", name: "#a3b3be" },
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

const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

interface TextStyle {
  readonly fontSize: number;
  readonly fontWeight: number;
  readonly lineHeight: number;
}

// The labels next to dots, like on Google Maps. Their names wrap too.
const LABEL_NAME: TextStyle = { fontSize: 13, fontWeight: 600, lineHeight: 15 };
const LABEL_STATUS: TextStyle = { fontSize: 11, fontWeight: 400, lineHeight: 13 };
const LABEL_STATUS_ALONE: TextStyle = { fontSize: 12, fontWeight: 500, lineHeight: 16 }; // Without a name
const LABEL = {
  maxWidth: 128,
  gap: 3, // Between it and its dot
  spacing: 32, // Clear space that it needs around it, since labels all over the map are just noise
  haloWidth: 2, // Outline around the letters, in the map's color
};

// From here on, labels have the parks' names, and closed rinks have labels too. Further out, all that text would
// drown out the open rinks, and Google's own labels.
const CLOSE_UP_ZOOM = 14;
// If fewer of the open rinks than this have room for their label, none of them get one. Otherwise the
// ones that do would look special, when they only have fewer neighbors.
const MIN_SHARE_WITH_LABELS = 0.75;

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
  /** Written next to its dot close up, if there is room, and next to its pin */
  readonly name: string;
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
  /** Where the label is from the place itself, if it has one */
  readonly labelBox: Box | null;
}

/** What is written next to a dot */
interface Label {
  /** None when zoomed out */
  readonly nameLines: readonly string[];
  /** Under the name */
  readonly status: string;
  readonly statusStyle: TextStyle;
  readonly width: number;
  readonly height: number;
}

type LabelSide = "left" | "right";

interface PlacedLabel {
  readonly label: Label;
  readonly side: LabelSide;
}

/**
 * Gets how each place looks at a whole zoom level. This doesn't depend on which part of the map is
 * on screen, so labels don't come and go while it is dragged. Zooming in only spreads places apart,
 * so what fits at a level also fits until the next one.
 * @param places - The most important ones first, since they get to place their label first
 */
export function getMarkerLooks(
  places: readonly RinkPlace[],
  level: number,
  words: StatusWords
): MarkerLook[] {
  const labels = placeLabels(places, level, words);
  return places.map(({ isOpen }, index) => getMarkerLook(level, isOpen, labels[index] ?? null));
}

/**
 * Gets how far a point is from a place's dot, pin or label, in pixels: 0 if it's on one of them.
 * @param point - Where it is from the place itself
 */
export function getDistanceToLook(
  { radius, height, labelBox }: MarkerLook,
  { x, y }: { readonly x: number; readonly y: number }
): number {
  const toCircle = Math.max(0, Math.hypot(x, y + height) - radius);
  // A pin also has a point, below its circle
  const toDot = Math.min(toCircle, Math.hypot(x, y - Math.min(0, Math.max(-height, y))));
  if (!labelBox) {
    return toDot;
  }
  const toLabel = Math.hypot(
    Math.max(labelBox.left - x, 0, x - labelBox.right),
    Math.max(labelBox.top - y, 0, y - labelBox.bottom)
  );
  return Math.min(toDot, toLabel);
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
 * Chooses which side of its dot each place's label goes on, or null where it has no room. Labels never
 * cover open rinks or each other. Those of open rinks may cover closed rinks if they have to.
 */
function placeLabels(
  places: readonly RinkPlace[],
  level: number,
  words: StatusWords
): readonly (PlacedLabel | null)[] {
  const dots = places.map(({ position, name, isOpen }) => {
    const { x, y } = toPixels(position, level);
    const radius = getDotRadius(level, isOpen);
    const box: Box = { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
    return { x, y, radius, name, isOpen, box };
  });
  const isCloseUp = level >= CLOSE_UP_ZOOM;
  const placed: (PlacedLabel | null)[] = places.map(() => null);
  const placedBoxes: Box[] = [];

  const placeLabelsOf = (isOpen: boolean): void => {
    dots.forEach((dot, index) => {
      if (dot.isOpen !== isOpen) {
        return;
      }
      const label = getLabel(isCloseUp ? dot.name : null, isOpen ? words.open : words.closed);
      let best: { side: LabelSide; box: Box; closedCovered: number } | null = null;
      for (const side of ["right", "left"] as const) {
        const box = moveBox(getLabelBox(dot.radius, label, side), dot);
        const spaced: Box = {
          left: box.left - LABEL.spacing,
          right: box.right + LABEL.spacing,
          top: box.top - LABEL.spacing,
          bottom: box.bottom + LABEL.spacing,
        };
        const closedCovered = dots.filter(
          (other) => other !== dot && !other.isOpen && overlap(box, other.box)
        ).length;
        const isBlocked =
          dots.some(
            (other) => other !== dot && (other.isOpen || !isOpen) && overlap(spaced, other.box)
          ) || placedBoxes.some((other) => overlap(spaced, other));
        if (!isBlocked && (!best || closedCovered < best.closedCovered)) {
          best = { side, box, closedCovered };
        }
      }
      if (best) {
        placed[index] = { label, side: best.side };
        placedBoxes.push(best.box);
      }
    });
  };

  placeLabelsOf(true);
  if (placedBoxes.length < dots.filter((dot) => dot.isOpen).length * MIN_SHARE_WITH_LABELS) {
    placed.fill(null);
    placedBoxes.length = 0;
  }
  if (isCloseUp) {
    placeLabelsOf(false);
  }
  return placed;
}

/**
 * Gets where a label is from the middle of its dot.
 */
function getLabelBox(radius: number, { width, height }: Label, side: LabelSide): Box {
  const left = side === "right" ? radius + LABEL.gap : -radius - LABEL.gap - width;
  return { left, right: left + width, top: -height / 2, bottom: height / 2 };
}

function moveBox(box: Box, { x, y }: { readonly x: number; readonly y: number }): Box {
  return { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y };
}

/**
 * Prepares what to write next to a dot.
 * @param name - Null to only write the status
 */
function getLabel(name: string | null, status: string): Label {
  const nameLines = name === null ? [] : wrapName(name, LABEL_NAME, LABEL.maxWidth);
  const statusStyle = name === null ? LABEL_STATUS_ALONE : LABEL_STATUS;
  const textWidth = Math.max(
    measureText(status, statusStyle),
    ...nameLines.map((line) => measureText(line, LABEL_NAME))
  );
  return {
    nameLines,
    status,
    statusStyle,
    width: textWidth + LABEL.haloWidth,
    height: nameLines.length * LABEL_NAME.lineHeight + statusStyle.lineHeight,
  };
}

function overlap(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

const textWidths = new Map<string, number>();

function measureText(text: string, { fontSize, fontWeight }: TextStyle): number {
  const key = `${fontWeight} ${fontSize} ${text}`;
  let width = textWidths.get(key);
  if (width === undefined) {
    const context = document.createElement("canvas").getContext("2d");
    if (context) {
      context.font = `${fontWeight} ${fontSize}px ${FONT_FAMILY}`;
    }
    width = Math.ceil(context?.measureText(text).width ?? text.length * fontSize * 0.6);
    textWidths.set(key, width);
  }
  return width;
}

const lookCache = new Map<string, MarkerLook>();

/**
 * Draws a dot and its label, if it has one, as a single icon. Places that look the same share it.
 */
function getMarkerLook(level: number, isOpen: boolean, placed: PlacedLabel | null): MarkerLook {
  const radius = getDotRadius(level, isOpen);
  const text = placed && [placed.side, ...placed.label.nameLines, placed.label.status].join("|");
  const key = `${radius}|${text}|${isDarkPage()}`;
  let look = lookCache.get(key);
  if (!look) {
    const { dotShadow, hasGaps, ...otherColors } = getColors();
    const colors = isOpen ? otherColors.open : otherColors.closed;
    const dotRadius = radius - DOT_MARGIN;
    const dotSpace = radius + SHADOW_SPACE;
    const labelBox = placed && getLabelBox(radius, placed.label, placed.side);
    // How far the icon goes from the middle of the dot, which is on a whole pixel
    const getSpace = (toLabel: number | undefined): number =>
      Math.ceil(Math.max(dotSpace, (toLabel ?? 0) + LABEL.haloWidth));
    const x = getSpace(labelBox ? -labelBox.left : undefined);
    const y = getSpace(labelBox ? -labelBox.top : undefined);
    const width = x + getSpace(labelBox?.right);
    const height = y + getSpace(labelBox?.bottom);
    const nameColor = isOpen ? colors.name : colors.word;
    const labelSvg =
      placed && labelBox
        ? drawLabel(placed, moveBox(labelBox, { x, y }), nameColor, colors.word)
        : "";
    // A shadow made of faint circles, since not every browser blurs the pictures that it draws
    const { color, opacity, layers, from, to, down } = dotShadow;
    const shadow = Array.from({ length: layers }, (_, layer) => {
      const layerRadius = dotRadius + from + ((to - from) * layer) / (layers - 1);
      return `<circle cx="${x}" cy="${y + down}" r="${layerRadius.toFixed(2)}" fill="${color}" fill-opacity="${opacity}"/>`;
    }).join("");
    // Drawn at three times its size, so that it stays sharp on phones
    const svg = `<svg width="${3 * width}" height="${3 * height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${shadow}<circle cx="${x}" cy="${y}" r="${dotRadius}" fill="${colors.dot}"/>${labelSvg}</svg>`;

    look = {
      icon: {
        url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
        scaledSize: new google.maps.Size(width, height),
        anchor: new google.maps.Point(x, y),
      },
      radius,
      gapRadius: hasGaps ? dotRadius + GAP_WIDTH : 0,
      height: 0,
      labelBox,
    };
    lookCache.set(key, look);
  }
  return look;
}

/**
 * Writes a label in an icon: the lines of the name, if it has one, and the status under them.
 * @param box - Where it goes
 */
function drawLabel(
  { label: { nameLines, status, statusStyle }, side }: PlacedLabel,
  box: Box,
  nameColor: string,
  statusColor: string
): string {
  const { halo, haloOpacity } = getColors();
  const [x, anchor] = side === "right" ? [box.left, "start"] : [box.right, "end"];
  const draw = (text: string, top: number, color: string, style: TextStyle): string =>
    `<text x="${x}" y="${top + style.lineHeight / 2 + style.fontSize * 0.35}" text-anchor="${anchor}" font-family="${FONT_FAMILY}" font-size="${style.fontSize}" font-weight="${style.fontWeight}" fill="${color}" stroke="${halo}" stroke-opacity="${haloOpacity}" stroke-width="${2 * LABEL.haloWidth}" stroke-linejoin="round" paint-order="stroke">${escapeHtml(text)}</text>`;
  const name = nameLines.map((line, index) =>
    draw(line, box.top + index * LABEL_NAME.lineHeight, nameColor, LABEL_NAME)
  );
  const statusTop = box.top + nameLines.length * LABEL_NAME.lineHeight;
  return [...name, draw(status, statusTop, statusColor, statusStyle)].join("");
}

/**
 * Marks a place with a pin and its name. The name goes on the side where it covers the fewest dots. The
 * pin and its name replace the labels that they would cover.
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
  const countCovered = ({ labelBox }: MarkerLook): number =>
    others.filter(({ look: { radius }, x, y }) => {
      const dot = { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
      return labelBox && overlap(labelBox, dot);
    }).length;
  const right = getPinLook(selected.isOpen, name, "right");
  const left = getPinLook(selected.isOpen, name, "left");
  const pin = countCovered(left) < countCovered(right) ? left : right;

  const newLooks = [...looks];
  newLooks[selectedIndex] = pin;
  const drop: Box = { left: -PIN.radius, right: PIN.radius, top: -PIN_HEIGHT, bottom: 0 };
  for (const { index, look, x, y } of others) {
    const label = look.labelBox && moveBox(look.labelBox, { x, y });
    if (label && [drop, pin.labelBox].some((box) => box && overlap(label, box))) {
      newLooks[index] = getMarkerLook(level, places[index]?.isOpen ?? false, null);
    }
  }
  return newLooks;
}

/**
 * Splits a name into lines that are short enough to go next to a dot or a pin.
 */
function wrapName(name: string, style: TextStyle, maxWidth: number): readonly string[] {
  const lines: string[] = [];
  // Hyphens can end a line too, since some names are long: "Georges-Saint-Pierre"
  for (const part of name.match(/[^ -]*[ -]+|[^ -]+/g) ?? [name]) {
    const last = lines.at(-1);
    if (last !== undefined && measureText((last + part).trim(), style) <= maxWidth) {
      lines[lines.length - 1] = last + part;
    } else {
      lines.push(part);
    }
  }
  return lines.map((line) => line.trim());
}

/**
 * Gets how the selected place looks, at any zoom level: a pin with its dot in it, and its name.
 * @param side - Which side of the pin the name is on
 */
export function getPinLook(isOpen: boolean, name: string, side: "left" | "right"): MarkerLook {
  const { radius, dotRadius, centerHeight, margin } = PIN;
  const lines = wrapName(name, NAME, NAME.maxWidth);
  const nameWidth = Math.max(...lines.map((line) => measureText(line, NAME)));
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
    labelBox: {
      left: side === "right" ? radius : -radius - NAME.gap - nameWidth,
      right: side === "right" ? radius + NAME.gap + nameWidth : -radius,
      top: -centerHeight - nameHeight / 2,
      bottom: -centerHeight + nameHeight / 2,
    },
  };
}
