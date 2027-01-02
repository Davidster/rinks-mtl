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
import { groupByLocation } from "../../src/public/rinkFilters.js";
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

// The parts of a browser that this code uses. Without a canvas, it estimates how wide words are.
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

const POSITIONS = [...groupByLocation(savedRinks.fr).values()].flatMap(([rink]) =>
  rink?.lat !== undefined && rink.lng !== undefined ? [{ lat: rink.lat, lng: rink.lng }] : []
);

/** Gets every place in the city, with every nth one open */
function getPlaces(openEvery: number): readonly RinkPlace[] {
  return POSITIONS.map((position, index) => ({ position, isOpen: index % openEvery === 0 }));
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

/** Gets where a place's dot and word are on the whole map */
function getBoxes(place: RinkPlace, look: MarkerLook | undefined, level: number) {
  assert.ok(look);
  const { x, y } = toPixels(place.position, level);
  const { radius, wordBox: word } = look;
  return {
    dot: { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius },
    word: word && {
      left: x + word.left,
      right: x + word.right,
      top: y + word.top,
      bottom: y + word.bottom,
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

test("words never cover each other or an open rink, however many are open", () => {
  for (const words of LANGUAGES) {
    for (const level of LEVELS) {
      for (const openEvery of [1, 2, 3, 10, 75, 1000]) {
        const places = getPlaces(openEvery);
        const looks = getMarkerLooks(places, level, words);
        const boxes = places.map((place, index) => getBoxes(place, looks[index], level));
        const name = `level ${level}, 1 in ${openEvery} open`;
        for (const [index, { word }] of boxes.entries()) {
          if (!word) {
            continue;
          }
          for (const [otherIndex, other] of boxes.entries()) {
            if (otherIndex === index) {
              continue;
            }
            assert.ok(!other.word || !overlap(word, other.word), `${name}: two words overlap`);
            // The words of open rinks may cover closed ones, since those matter less
            if (places[otherIndex]?.isOpen || !places[index]?.isOpen) {
              assert.ok(!overlap(word, other.dot), `${name}: a word covers a dot`);
            }
          }
        }
      }
    }
  }
});

test("closed rinks only get words close up", () => {
  const places = getPlaces(1000).map((place) => ({ ...place, isOpen: false }));
  const countWords = (level: number) =>
    getMarkerLooks(places, level, FR).filter((look) => look.wordBox).length;
  assert.equal(countWords(13), 0);
  assert.ok(countWords(14) > 0);
  assert.ok(countWords(17) > countWords(14));
});

test("open rinks get words when most of them have room, or none do", () => {
  const countWords = (openEvery: number, level: number) => {
    const places = getPlaces(openEvery);
    const looks = getMarkerLooks(places, level, FR);
    const openLooks = looks.filter((_look, index) => places[index]?.isOpen);
    return openLooks.filter((look) => look.wordBox).length / openLooks.length;
  };
  for (const openEvery of [1, 2, 5, 30, 75]) {
    for (const level of LEVELS) {
      const share = countWords(openEvery, level);
      assert.ok(share === 0 || share >= 0.75, `1 in ${openEvery}, level ${level}: ${share}`);
    }
  }
  assert.equal(countWords(1, 10), 0, "All open, seen from far");
  assert.equal(countWords(75, 11), 1, "Two open ones, far apart");
});

test("a word goes on the side that has room, and nowhere if neither does", () => {
  const origin = { lat: 45.5, lng: -73.6 };
  const at = (x: number, isOpen: boolean): RinkPlace => ({
    position: shiftByPixels(origin, { x, y: 0 }, 15),
    isOpen,
  });
  const getWord = (places: readonly RinkPlace[]) =>
    getMarkerLooks(places, 15, FR)[0]?.wordBox ?? null;

  const alone = getWord([at(0, true)]);
  assert.ok(alone && alone.left > 0, "On the right by default");
  const blockedRight = getWord([at(0, true), at(60, true)]);
  assert.ok(blockedRight && blockedRight.right < 0, "On the left if there is a rink on the right");
  const closedRight = getWord([at(0, true), at(40, false)]);
  assert.ok(closedRight && closedRight.right < 0, "Doesn't cover closed rinks if it can");
  assert.equal(getWord([at(0, false), at(60, true), at(-60, true)]), null, "No room");
});

test("works without any rinks", () => {
  assert.deepEqual(getMarkerLooks([], 12, FR), []);
});

test("the icon contains the right word, and points at the rink's exact spot", () => {
  const looks = getMarkerLooks(getPlaces(75), 15, FR);
  for (const [index, { icon, wordBox, radius }] of looks.entries()) {
    const svg = decodeURIComponent(icon.url.split(",").slice(1).join(","));
    const word = index % 75 === 0 ? "Ouverte" : "Fermée";
    assert.equal(svg.includes(`>${word}</text>`), wordBox !== null);
    assert.ok(svg.includes(`cx="${icon.anchor.x}" cy="${icon.anchor.y}"`));
    assert.ok(icon.anchor.x >= radius && icon.anchor.x <= icon.scaledSize.width - radius);
  }
});

test("measures how far a tap is from a dot and its word", () => {
  const look = getMarkerLooks([{ position: { lat: 45.5, lng: -73.6 }, isOpen: true }], 15, FR)[0];
  assert.ok(look?.wordBox);
  const { radius, wordBox } = look;
  assert.equal(getDistanceToLook(look, { x: 0, y: 0 }), 0);
  assert.equal(getDistanceToLook(look, { x: radius, y: 0 }), 0);
  assert.equal(getDistanceToLook(look, { x: -radius - 5, y: 0 }), 5);
  assert.equal(getDistanceToLook(look, { x: 0, y: radius + 7 }), 7);
  assert.equal(getDistanceToLook(look, { x: wordBox.right - 1, y: 0 }), 0);
  assert.equal(getDistanceToLook(look, { x: wordBox.right + 9, y: 0 }), 9);
  assert.equal(getDistanceToLook(look, { x: wordBox.right + 3, y: wordBox.bottom + 4 }), 5);
  assert.equal(getDistanceToLook({ ...look, wordBox: null }, { x: radius + 9, y: 0 }), 9);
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
      const { icon, wordBox } = look;
      assert.deepEqual(tip, { x: icon.anchor.x, y: icon.anchor.y });
      assert.ok(wordBox);
      assert.ok(wordBox.right <= 165 && wordBox.left >= -165, `Fits on a small phone: ${name}`);
      assert.ok(icon.anchor.x + wordBox.left >= 0 && icon.anchor.y + wordBox.top >= 0);
      assert.ok(icon.anchor.x + wordBox.right <= icon.scaledSize.width);
      assert.ok(icon.anchor.y + wordBox.bottom <= icon.scaledSize.height);
    }
  }
});

test("the pin's name avoids other dots, and replaces the words that it covers", () => {
  const origin = { lat: 45.5, lng: -73.6 };
  const at = (x: number, y: number): RinkPlace => ({
    position: shiftByPixels(origin, { x, y }, 15),
    isOpen: true,
  });
  const select = (...others: readonly RinkPlace[]): MarkerLook[] => {
    const places = [at(0, 0), ...others];
    const looks = getMarkerLooks(places, 15, FR);
    assert.ok(others.length !== 1 || looks[1]?.wordBox, "Has a word at first");
    return getSelectedLooks(looks, places, 0, 15, "Parc Jarry");
  };
  const isOnRight = (look: MarkerLook | undefined) => (look?.wordBox?.right ?? 0) > 20;
  assert.ok(isOnRight(select()[0]));
  assert.ok(!isOnRight(select(at(60, -28))[0]));
  assert.ok(isOnRight(select(at(60, -28), at(-60, -28))[0]), "Covers one if it has to");

  const [pin, other] = select(at(-60, -28));
  assert.ok(isOnRight(pin));
  assert.ok(other?.wordBox, "Keeps a word that is out of the way");
  const [, covered] = select(at(120, -28), at(-60, -28), at(-60, -28));
  assert.equal(covered?.wordBox, null);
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
