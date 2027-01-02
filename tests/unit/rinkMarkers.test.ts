import assert from "node:assert/strict";
import { test } from "node:test";
import savedRinks from "../data/rinks.json" with { type: "json" };
import {
  distanceKm,
  fromPixels,
  getLatStretch,
  shiftByPixels,
  toPixels,
} from "../../src/public/mapGeometry.js";
import { getMainRink, groupByLocation } from "../../src/public/rinkFilters.js";
import { escapeHtml } from "../../src/public/rinkText.js";
import {
  getDistanceToLook,
  getDotRadius,
  getMarkerLooks,
  getPinLook,
  getSelectedLooks,
  type MarkerLook,
  type RinkPlace,
} from "../../src/public/rinkMarkers.js";

// The parts of a browser that this code uses. Without a canvas, it estimates how wide text is.
class Point {
  constructor(
    readonly x: number,
    readonly y: number
  ) {}
}
class Size {
  constructor(
    readonly width: number,
    readonly height: number
  ) {}
}
Object.assign(globalThis, {
  google: { maps: { Point, Size } },
  document: {
    createElement: () => ({ getContext: () => null }),
    documentElement: { classList: { contains: () => false } },
  },
});

const LEVELS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
const LANGUAGES = [
  { open: "Ouverte", closed: "Fermée" },
  { open: "Open", closed: "Closed" },
];
const FR = { open: "Ouverte", closed: "Fermée" };

const PARKS = [...groupByLocation(savedRinks.fr).values()].flatMap((rinks) => {
  const { name, lat, lng } = getMainRink(rinks) ?? {};
  return name !== undefined && lat !== undefined && lng !== undefined
    ? [{ name, position: { lat, lng } }]
    : [];
});
const POSITIONS = PARKS.map(({ position }) => position);

/** Gets every place in the city, with every nth one open */
function getPlaces(openEvery: number): readonly RinkPlace[] {
  return PARKS.map((park, index) => ({ ...park, isOpen: index % openEvery === 0 }));
}

/** Gets the text in an icon, line by line */
function getLines(look: MarkerLook | undefined): readonly string[] {
  const svg = decodeURIComponent(look?.icon.url.split(",").slice(1).join(",") ?? "");
  return [...svg.matchAll(/<text[^>]*>([^<]*)</g)].map(([, line = ""]) => line);
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function overlap(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Gets where a place's dot and label are on the whole map */
function getBoxes(place: RinkPlace, look: MarkerLook | undefined, level: number) {
  assert.ok(look);
  const { x, y } = toPixels(place.position, level);
  const { radius, labelBox: label } = look;
  return {
    dot: { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius },
    label: label && {
      left: x + label.left,
      right: x + label.right,
      top: y + label.top,
      bottom: y + label.bottom,
    },
  };
}

test("every place always has a dot, bigger if it is open", () => {
  assert.equal(POSITIONS.length, 145);
  for (const level of LEVELS) {
    assert.ok(getDotRadius(level, true) > getDotRadius(level, false));
    const places = getPlaces(4);
    const looks = getMarkerLooks(places, level, FR);
    assert.equal(looks.length, places.length);
    for (const [index, { isOpen }] of places.entries()) {
      assert.equal(looks[index]?.radius, getDotRadius(level, isOpen));
    }
  }
});

test("labels never cover each other or an open rink, however many are open", () => {
  for (const words of LANGUAGES) {
    for (const level of LEVELS) {
      for (const openEvery of [1, 2, 3, 10, 75, 1000]) {
        const places = getPlaces(openEvery);
        const looks = getMarkerLooks(places, level, words);
        const boxes = places.map((place, index) => getBoxes(place, looks[index], level));
        const name = `level ${level}, 1 in ${openEvery} open`;
        for (const [index, { label }] of boxes.entries()) {
          if (!label) {
            continue;
          }
          for (const [otherIndex, other] of boxes.entries()) {
            if (otherIndex === index) {
              continue;
            }
            assert.ok(!other.label || !overlap(label, other.label), `${name}: two labels overlap`);
            // The labels of open rinks may cover closed ones, since those matter less
            if (places[otherIndex]?.isOpen || !places[index]?.isOpen) {
              assert.ok(!overlap(label, other.dot), `${name}: a label covers a dot`);
            }
          }
        }
      }
    }
  }
});

test("closed rinks only get labels close up", () => {
  const places = getPlaces(1000).map((place) => ({ ...place, isOpen: false }));
  const countLabels = (level: number) =>
    getMarkerLooks(places, level, FR).filter((look) => look.labelBox).length;
  assert.equal(countLabels(13), 0);
  assert.ok(countLabels(14) > 0);
  assert.ok(countLabels(17) > countLabels(14));
});

test("open rinks get labels when most of them have room, or none do", () => {
  const countLabels = (openEvery: number, level: number) => {
    const places = getPlaces(openEvery);
    const looks = getMarkerLooks(places, level, FR);
    const openLooks = looks.filter((_look, index) => places[index]?.isOpen);
    return openLooks.filter((look) => look.labelBox).length / openLooks.length;
  };
  for (const openEvery of [1, 2, 5, 30, 75]) {
    for (const level of LEVELS) {
      const share = countLabels(openEvery, level);
      assert.ok(share === 0 || share >= 0.75, `1 in ${openEvery}, level ${level}: ${share}`);
    }
  }
  assert.equal(countLabels(1, 10), 0, "All open, seen from far");
  assert.equal(countLabels(75, 11), 1, "Two open ones, far apart");
});

test("a label goes on the side that has room, and nowhere if neither does", () => {
  const origin = { lat: 45.5, lng: -73.6 };
  const at = (x: number, isOpen: boolean): RinkPlace => ({
    position: shiftByPixels(origin, { x, y: 0 }, 15),
    isOpen,
    name: "Parc Jarry",
  });
  const getLabelBox = (places: readonly RinkPlace[]) =>
    getMarkerLooks(places, 15, FR)[0]?.labelBox ?? null;

  const alone = getLabelBox([at(0, true)]);
  assert.ok(alone && alone.left > 0, "On the right by default");
  const blockedRight = getLabelBox([at(0, true), at(60, true)]);
  assert.ok(blockedRight && blockedRight.right < 0, "On the left if there is a rink on the right");
  const closedRight = getLabelBox([at(0, true), at(40, false)]);
  assert.ok(closedRight && closedRight.right < 0, "Doesn't cover closed rinks if it can");
  assert.equal(getLabelBox([at(0, false), at(60, true), at(-60, true)]), null, "No room");
});

const origin = { lat: 45.5, lng: -73.6 };

/** Gets a place some pixels away from the origin at zoom 15 */
function placeAt(x: number, y: number, isOpen: boolean, name = "Parc Jarry"): RinkPlace {
  return { position: shiftByPixels(origin, { x, y }, 15), isOpen, name };
}

test("a label has the whole name, and the status under it", () => {
  const names = [...new Set([...savedRinks.fr, ...savedRinks.en].map(({ name }) => name))];
  for (const name of [...names, "Parc A & B <i>"]) {
    for (const isOpen of [true, false]) {
      const [look] = getMarkerLooks([placeAt(0, 0, isOpen, name)], 15, FR);
      const lines = getLines(look);
      assert.equal(lines.at(-1), isOpen ? "Ouverte" : "Fermée");
      const written = lines.slice(0, -1).join("").replaceAll(" ", "");
      assert.equal(written, escapeHtml(name).replaceAll(" ", ""));
      assert.ok(look?.labelBox);
      const { icon, labelBox } = look;
      assert.ok(icon.anchor.x + labelBox.right <= icon.scaledSize.width, "Not cut off");
      assert.ok(icon.anchor.y + labelBox.top >= 0);
      assert.ok(icon.anchor.y + labelBox.bottom <= icon.scaledSize.height);
    }
  }
});

test("zoomed out, labels only have the status", () => {
  const places = [placeAt(0, 0, true), placeAt(0, 300, false)];
  for (const [level, open, closed] of [
    [11, ["Ouverte"], []],
    [13, ["Ouverte"], []],
    [14, ["Parc Jarry", "Ouverte"], ["Parc Jarry", "Fermée"]],
    [17, ["Parc Jarry", "Ouverte"], ["Parc Jarry", "Fermée"]],
  ] as const) {
    const looks = getMarkerLooks(places, level, FR);
    assert.deepEqual(looks.map(getLines), [open, closed], `Level ${level}`);
  }
});

test("works without any rinks", () => {
  assert.deepEqual(getMarkerLooks([], 12, FR), []);
});

test("the icon points at the rink's exact spot, whichever side its label is on", () => {
  const looks = getMarkerLooks(getPlaces(3), 14, FR);
  for (const { icon, radius } of looks) {
    const svg = decodeURIComponent(icon.url.split(",").slice(1).join(","));
    assert.ok(svg.includes(`cx="${icon.anchor.x}" cy="${icon.anchor.y}"`));
    assert.ok(Number.isInteger(icon.anchor.x) && Number.isInteger(icon.anchor.y));
    assert.ok(icon.anchor.x >= radius && icon.anchor.x <= icon.scaledSize.width - radius);
    assert.ok(icon.anchor.y >= radius && icon.anchor.y <= icon.scaledSize.height - radius);
  }
});

test("measures how far a tap is from a dot and its label", () => {
  const look = getMarkerLooks([placeAt(0, 0, true)], 15, FR)[0];
  assert.ok(look?.labelBox);
  const { radius, labelBox } = look;
  assert.equal(getDistanceToLook(look, { x: 0, y: 0 }), 0);
  assert.equal(getDistanceToLook(look, { x: radius, y: 0 }), 0);
  assert.equal(getDistanceToLook(look, { x: -radius - 5, y: 0 }), 5);
  assert.equal(getDistanceToLook(look, { x: 0, y: radius + 7 }), 7);
  assert.equal(getDistanceToLook(look, { x: labelBox.right - 1, y: 0 }), 0);
  assert.equal(getDistanceToLook(look, { x: labelBox.right + 9, y: 0 }), 9);
  assert.equal(getDistanceToLook(look, { x: labelBox.right + 3, y: labelBox.bottom + 4 }), 5);
  assert.equal(getDistanceToLook({ ...look, labelBox: null }, { x: radius + 9, y: 0 }), 9);
});

test("the pin can be tapped from its tip to its top", () => {
  const pin = getPinLook(true, "Parc Jarry", "right");
  for (const y of [0, -5, -11, -28, -45]) {
    assert.equal(getDistanceToLook(pin, { x: 0, y }), 0);
  }
  assert.equal(getDistanceToLook(pin, { x: 0, y: 4 }), 4);
  assert.equal(getDistanceToLook(pin, { x: 0, y: -50 }), 5);
  assert.equal(getDistanceToLook(pin, { x: -20, y: -28 }), 3);
  assert.equal(getDistanceToLook(pin, { x: 40, y: -28 }), 0, "On its name");
});

/** Reads the text in an icon, and where its pin's tip is */
function readPin({ icon }: MarkerLook) {
  const svg = decodeURIComponent(icon.url.split(",").slice(1).join(","));
  const lines = [...svg.matchAll(/<tspan[^>]*>([^<]*)</g)].map(([, line = ""]) => line);
  const [, x, y] = svg.match(/ d="M([\d.]+) ([\d.]+)L/) ?? [];
  return { svg, lines, tip: { x: Number(x), y: Number(y) } };
}

test("the pin has the whole name next to it, and points at the exact spot", () => {
  const names = [...new Set([...savedRinks.fr, ...savedRinks.en].map(({ name }) => name))];
  for (const name of [...names, "Parc A & B <i>"]) {
    for (const side of ["left", "right"] as const) {
      const look = getPinLook(true, name, side);
      const { lines, tip } = readPin(look);
      assert.equal(lines.join("").replaceAll(" ", ""), escapeHtml(name).replaceAll(" ", ""));
      const { icon, labelBox } = look;
      assert.deepEqual(tip, { x: icon.anchor.x, y: icon.anchor.y });
      assert.ok(labelBox);
      assert.ok(labelBox.right <= 165 && labelBox.left >= -165, `Fits on a small phone: ${name}`);
      assert.ok(icon.anchor.x + labelBox.left >= 0 && icon.anchor.y + labelBox.top >= 0);
      assert.ok(icon.anchor.x + labelBox.right <= icon.scaledSize.width);
      assert.ok(icon.anchor.y + labelBox.bottom <= icon.scaledSize.height);
    }
  }
});

test("the pin's name avoids other dots, and it replaces the labels that it covers", () => {
  const select = (...others: readonly RinkPlace[]): MarkerLook[] => {
    const places = [placeAt(0, 0, true), ...others];
    const looks = getMarkerLooks(places, 15, FR);
    assert.ok(others.length !== 1 || looks[1]?.labelBox, "Has a label at first");
    return getSelectedLooks(looks, places, 0, 15, "Parc Jarry");
  };
  const isOnRight = (look: MarkerLook | undefined) => (look?.labelBox?.right ?? 0) > 20;
  assert.ok(isOnRight(select()[0]));
  assert.ok(!isOnRight(select(placeAt(60, -28, true))[0]));
  const both = select(placeAt(60, -28, true), placeAt(-60, -28, true));
  assert.ok(isOnRight(both[0]), "Covers one if it has to");

  const [pin, other] = select(placeAt(-60, -28, true));
  assert.ok(isOnRight(pin));
  assert.ok(other, "The other one is still there");
  const [, far] = select(placeAt(-150, 80, true));
  assert.ok(far?.labelBox, "Keeps a label that is out of the way");
  const [, underName] = select(placeAt(90, -15, false), placeAt(-60, -28, true));
  assert.equal(underName?.labelBox, null);
  // On the left of the pin, with its label on the pin
  const [, underPin] = select(placeAt(-40, -10, false), placeAt(-90, -10, true));
  assert.equal(underPin?.labelBox, null);
});

test("converts positions to pixels and back", () => {
  for (const position of POSITIONS) {
    for (const zoom of [0, 10, 15.5, 20]) {
      const back = fromPixels(toPixels(position, zoom), zoom);
      assert.ok(Math.abs(back.lat - position.lat) < 1e-9);
      assert.ok(Math.abs(back.lng - position.lng) < 1e-9);
    }
  }
  // The whole world is 256 pixels wide at zoom 0, and square
  assert.equal(toPixels({ lat: 0, lng: 180 }, 0).x, 128);
  assert.ok(Math.abs(toPixels({ lat: 85.0511287798, lng: 0 }, 0).y + 128) < 1e-6);
});

test("shifts a position by pixels", () => {
  const start = { lat: 45.5, lng: -73.6 };
  const before = toPixels(start, 15);
  const after = toPixels(shiftByPixels(start, { x: 100, y: -200 }, 15), 15);
  assert.ok(Math.abs(after.x - before.x - 100) < 0.1);
  assert.ok(Math.abs(after.y - before.y + 200) < 0.1);
  assert.ok(Math.abs(getLatStretch(60) - 2) < 1e-9);
});

test("measures distances in kilometers", () => {
  const cityHall = { lat: 45.5088, lng: -73.554 };
  const stadium = { lat: 45.5579, lng: -73.5515 };
  assert.equal(distanceKm(cityHall, cityHall), 0);
  assert.ok(Math.abs(distanceKm(cityHall, stadium) - 5.46) < 0.05);
  assert.equal(distanceKm(cityHall, stadium), distanceKm(stadium, cityHall));
});
