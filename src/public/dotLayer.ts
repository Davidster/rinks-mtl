/**
 * Shows the rinks' dots on the map and handles clicks on them. Google's markers are page elements
 * that it moves one by one on every frame, which made phones choppy with 145 of them, so the dots are
 * drawn on a canvas over the map instead. Google's markers are only the fallback, for devices that
 * can't show the vector map. Everything but the drawing is the same for both.
 */

import { fromPixels, toPixels } from "./mapGeometry.js";
import {
  getDistanceToLook,
  getMarkerLooks,
  getSelectedLooks,
  type MarkerIcon,
  type MarkerLook,
  type RinkPlace,
  type StatusWords,
} from "./rinkMarkers.js";

/** A place that can be clicked */
export interface DotPlace extends RinkPlace {
  /** Shown when hovering the dot */
  readonly title: string;
}

export interface DotLayer<Place extends DotPlace> {
  /**
   * Replaces the places on the map.
   * @param places - The most important ones first, since they get to place their label first
   * @param selected - The place to mark with a pin, even if it isn't one of the others
   */
  show(places: readonly Place[], selected: Place | null): void;
  /** Takes the dots off the map, before another map replaces it */
  remove(): void;
}

/** What to draw */
interface Dots<Place extends RinkPlace = RinkPlace> {
  readonly places: readonly Place[];
  /** Gets which places are drawn over others: the selected one, then open ones, then closed ones */
  readonly getRank: (place: RinkPlace) => number;
  /** Gets how each place looks at a whole zoom level */
  getLooks(level: number): readonly MarkerLook[];
}

/** A way of drawing the dots */
interface DotDrawer {
  show(dots: Dots): void;
  remove(): void;
}

// How far from a dot or its label a click still counts, in pixels
const TOUCH_REACH = 12;
const MOUSE_REACH = 2;

// How many different icons to keep, drawn. Nearly every park has its own, with its name, so this is enough for
// two zoom levels, without filling up phones' memory.
const MAX_PICTURES = 400;

/**
 * Adds a layer for dots to a map, without any yet.
 * @param onClick - Gets the place that was clicked, or null if it was another part of the map
 */
export function createDotLayer<Place extends DotPlace>(
  map: google.maps.Map,
  words: StatusWords,
  onClick: (place: Place | null) => void
): DotLayer<Place> {
  let dots: Dots<Place> = getDots([], null, words);
  let drawer: DotDrawer | null = null;

  const setDrawer = (newDrawer: DotDrawer): void => {
    drawer?.remove();
    drawer = newDrawer;
    drawer.show(dots);
  };
  const chooseDrawer = (): void => {
    // Until the map has started, it isn't known whether the device can show a vector map
    const type = map.getRenderingType();
    if (type === "VECTOR") {
      setDrawer(createCanvasDrawer(map, () => setDrawer(createMarkerDrawer(map))));
    } else if (type === "RASTER") {
      setDrawer(createMarkerDrawer(map));
    }
  };
  map.addListener("renderingtype_changed", chooseDrawer);
  chooseDrawer();

  const findPlace = (position: google.maps.LatLng | null): Place | null => {
    const zoom = map.getZoom();
    if (!position || zoom === undefined) {
      return null;
    }
    const reach = window.matchMedia("(pointer: coarse)").matches ? TOUCH_REACH : MOUSE_REACH;
    const looks = dots.getLooks(getLevel(zoom));
    const clicked = toPixels(position.toJSON(), zoom);
    let closest: { place: Place; distance: number } | null = null;
    for (const [index, place] of dots.places.entries()) {
      const look = looks[index];
      if (!look) {
        continue;
      }
      const { x, y } = toPixels(place.position, zoom);
      const distance = getDistanceToLook(look, { x: clicked.x - x, y: clicked.y - y });
      // Where dots overlap, the one on top wins
      const isCloser =
        !closest ||
        distance < closest.distance ||
        (distance === closest.distance && dots.getRank(place) >= dots.getRank(closest.place));
      if (distance <= reach && isCloser) {
        closest = { place, distance };
      }
    }
    return closest?.place ?? null;
  };

  map.addListener("click", (event: google.maps.MapMouseEvent) => {
    const place = findPlace(event.latLng);
    if (place) {
      event.stop(); // Google would also open its own popup if there is a park under the dot
    }
    onClick(place);
  });

  let hoveredPlace: Place | null = null;
  const setHoveredPlace = (place: Place | null): void => {
    if (place !== hoveredPlace) {
      hoveredPlace = place;
      map.setOptions({ draggableCursor: place ? "pointer" : null });
      map.getDiv().title = place?.title ?? "";
    }
  };
  if (window.matchMedia("(hover: hover)").matches) {
    map.addListener("mousemove", (event: google.maps.MapMouseEvent) =>
      setHoveredPlace(findPlace(event.latLng))
    );
    map.addListener("mouseout", () => setHoveredPlace(null));
  }

  return {
    show: (places, selected) => {
      dots = getDots(places, selected, words);
      setHoveredPlace(null);
      drawer?.show(dots);
    },
    remove: () => {
      drawer?.remove();
      drawer = null;
    },
  };
}

function getLevel(zoom: number): number {
  return Math.floor(zoom + 1e-6); // Flying to zoom 15 can end at 14.9999999
}

function getDots<Place extends DotPlace>(
  otherPlaces: readonly Place[],
  selected: Place | null,
  words: StatusWords
): Dots<Place> {
  const isSelected = ({ position }: RinkPlace): boolean =>
    position.lat === selected?.position.lat && position.lng === selected.position.lng;
  const places =
    selected && !otherPlaces.some(isSelected) ? [...otherPlaces, selected] : otherPlaces;
  const selectedIndex = places.findIndex(isSelected);
  const looksByLevel = new Map<number, readonly MarkerLook[]>();
  return {
    places,
    getRank: (place) => (isSelected(place) ? 3 : place.isOpen ? 2 : 1),
    getLooks: (level) => {
      let looks = looksByLevel.get(level);
      if (!looks) {
        // The selected place also gets its usual look first, so that the labels around it stay
        looks = getMarkerLooks(places, level, words);
        if (selected) {
          looks = getSelectedLooks(looks, places, selectedIndex, level, selected.name);
        }
        looksByLevel.set(level, looks);
      }
      return looks;
    },
  };
}

/** A dot on the canvas */
interface DrawnDot {
  /** Where it is from the origin, in hundreds of pixels */
  readonly x: number;
  readonly y: number;
  readonly icon: MarkerIcon;
  /** How far from its middle to cut off the dots under it, or 0 if it isn't on top of any */
  readonly gapRadius: number;
}

/** Where the map draws a place: x and y go from -w to w across the screen */
interface ProjectedPoint {
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

// Any place can be the origin. The other two are 100 pixels to the right of it and below it at this
// zoom level. The map is flat, so where it draws these three is enough to know where any place goes.
const UNIT_ZOOM = 10;
const ORIGIN = { lat: 45.5, lng: -73.6 };
const ORIGIN_PIXELS = toPixels(ORIGIN, UNIT_ZOOM);
const REFERENCES = {
  origin: { ...ORIGIN, altitude: 0 },
  right: {
    ...fromPixels({ x: ORIGIN_PIXELS.x + 100, y: ORIGIN_PIXELS.y }, UNIT_ZOOM),
    altitude: 0,
  },
  below: {
    ...fromPixels({ x: ORIGIN_PIXELS.x, y: ORIGIN_PIXELS.y + 100 }, UNIT_ZOOM),
    altitude: 0,
  },
};

/**
 * Draws dots on a canvas right above the vector map's own.
 * @param onUnavailable - Called if the canvas can't be added to the map
 */
function createCanvasDrawer(map: google.maps.Map, onUnavailable: () => void): DotDrawer {
  const canvas = document.createElement("canvas");
  canvas.className = "dot-canvas";
  canvas.style.cssText = "position: absolute; left: 0; top: 0; pointer-events: none";
  const context = canvas.getContext("2d");

  const updateSize = (): void => {
    const { clientWidth, clientHeight } = map.getDiv();
    const width = Math.round(clientWidth * window.devicePixelRatio);
    const height = Math.round(clientHeight * window.devicePixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${clientWidth}px`;
      canvas.style.height = `${clientHeight}px`;
    }
  };

  // Drawing an SVG is slow, so each different icon is drawn once and then copied
  const pictures = new Map<string, HTMLCanvasElement>();
  let dots: Dots | null = null;
  let level: number | null = null;
  let drawing: readonly DrawnDot[] = [];

  const updateDrawing = async (): Promise<void> => {
    if (!dots || level === null) {
      return;
    }
    const newDots = dots;
    const newLevel = level;
    const looks = newDots.getLooks(newLevel);
    const icons = new Map(looks.map(({ icon }) => [icon.url, icon]));
    await Promise.all(
      Array.from(icons.values(), async (icon) => {
        if (!pictures.has(icon.url)) {
          pictures.set(icon.url, await drawPicture(icon, () => overlay.requestRedraw()));
        }
      })
    );
    // The old dots stay until the new pictures are ready, so that they don't blink
    if (dots !== newDots || level !== newLevel) {
      return;
    }
    const sorted = newDots.places
      .flatMap((place, index) => {
        const { x, y } = toPixels(place.position, UNIT_ZOOM);
        const look = looks[index];
        const rank = newDots.getRank(place);
        return look
          ? [{ x: (x - ORIGIN_PIXELS.x) / 100, y: (y - ORIGIN_PIXELS.y) / 100, look, rank }]
          : [];
      })
      .sort((a, b) => a.rank - b.rank);
    // Cutting takes time on every frame, so only the dots that are on top of others do it
    const scale = 100 * 2 ** (newLevel - UNIT_ZOOM);
    drawing = sorted.map(({ x, y, look }, index) => {
      const isOnOthers = sorted
        .slice(0, index)
        .some(
          (other) => Math.hypot(other.x - x, other.y - y) * scale < other.look.radius + look.radius
        );
      return { x, y, icon: look.icon, gapRadius: isOnOthers ? look.gapRadius : 0 };
    });
    for (const url of pictures.keys()) {
      if (pictures.size <= MAX_PICTURES) {
        break;
      }
      if (!icons.has(url)) {
        pictures.delete(url);
      }
    }
    overlay.requestRedraw();
  };

  // The dots aren't drawn in the map's own graphics, where Google's labels would cover them. This is
  // only used to draw at the same time as the map, with the same camera. What the map object says
  // about its center and zoom is late while zooming fast, which made the dots drift.
  const overlay = new google.maps.WebGLOverlayView();
  overlay.onAdd = () => undefined;
  overlay.onRemove = () => canvas.remove();
  overlay.onContextLost = () => canvas.remove();
  overlay.onContextRestored = ({ gl }) => {
    // Google doesn't document where its canvas is, so be ready for that to change
    if (context && "after" in gl.canvas && map.getDiv().contains(gl.canvas)) {
      // Safari shows a canvas at low resolution if it has as many pixels as CSS pixels, like new ones
      // do, and can keep doing so after it is resized (https://bugs.webkit.org/show_bug.cgi?id=256260)
      updateSize();
      gl.canvas.after(canvas);
    } else {
      console.warn("Can't draw dots over the map, so using Google's markers");
      setTimeout(onUnavailable, 0);
    }
  };
  overlay.onDraw = ({ transformer }) => {
    if (!context) {
      return;
    }
    const newLevel = getLevel(transformer.getCameraParams().zoom);
    if (newLevel !== level) {
      level = newLevel;
      void updateDrawing();
    }

    updateSize();
    const { width, height } = canvas;
    const ratio = window.devicePixelRatio;
    context.clearRect(0, 0, width, height);

    const project = (place: google.maps.LatLngAltitudeLiteral): ProjectedPoint => {
      const matrix = transformer.fromLatLngAltitude(place);
      return { x: matrix[12] ?? 0, y: matrix[13] ?? 0, w: matrix[15] ?? 0 };
    };
    const origin = project(REFERENCES.origin);
    const right = project(REFERENCES.right);
    const below = project(REFERENCES.below);
    for (const { x, y, icon, gapRadius } of drawing) {
      const get = (axis: keyof ProjectedPoint): number =>
        origin[axis] + x * (right[axis] - origin[axis]) + y * (below[axis] - origin[axis]);
      const w = get("w");
      // Whole pixels keep text sharp
      const left = Math.round((get("x") / w / 2 + 0.5) * width - icon.anchor.x * ratio);
      const top = Math.round((0.5 - get("y") / w / 2) * height - icon.anchor.y * ratio);
      const picture = pictures.get(icon.url);
      if (
        picture &&
        w > 0 && // Not behind the camera
        left < width &&
        top < height &&
        left > -picture.width &&
        top > -picture.height
      ) {
        if (gapRadius > 0) {
          // Erases what is there, so that the map shows in the gap
          context.globalCompositeOperation = "destination-out";
          context.beginPath();
          const [middleX, middleY] = [left + icon.anchor.x * ratio, top + icon.anchor.y * ratio];
          context.arc(middleX, middleY, gapRadius * ratio, 0, 2 * Math.PI);
          context.fill();
          context.globalCompositeOperation = "source-over";
        }
        context.drawImage(picture, left, top);
      }
    }
  };
  canvas.addEventListener("contextrestored", () => overlay.requestRedraw());
  overlay.setMap(map);

  return {
    show: (newDots) => {
      dots = newDots;
      void updateDrawing();
    },
    remove: () => overlay.setMap(null),
  };
}

/**
 * Draws an icon on a small canvas of its own, to copy from. Browsers can restart their graphics, like on
 * phones that need memory, which makes every canvas blank, so it is then drawn again.
 * @param onDrawnAgain - Called when that happens
 */
async function drawPicture(
  { url, scaledSize }: MarkerIcon,
  onDrawnAgain: () => void
): Promise<HTMLCanvasElement> {
  const image = document.createElement("img");
  image.src = url;
  await image.decode();
  const picture = document.createElement("canvas");
  picture.width = Math.round(scaledSize.width * window.devicePixelRatio);
  picture.height = Math.round(scaledSize.height * window.devicePixelRatio);
  const draw = (): void =>
    picture.getContext("2d")?.drawImage(image, 0, 0, picture.width, picture.height);
  draw();
  picture.addEventListener("contextrestored", () => {
    draw();
    onDrawnAgain();
  });
  return picture;
}

/**
 * Draws dots with Google's markers. Clicks go through them to the map, like with the canvas.
 */
function createMarkerDrawer(map: google.maps.Map): DotDrawer {
  let dots: Dots | null = null;
  let markers: readonly google.maps.Marker[] = [];
  let level: number | null = null;

  const removeMarkers = (): void => markers.forEach((marker) => marker.setMap(null));
  const zoomListener = map.addListener("zoom_changed", () => {
    const newLevel = getLevel(map.getZoom() ?? 0);
    if (dots && newLevel !== level) {
      level = newLevel;
      const looks = dots.getLooks(level);
      markers.forEach((marker, index) => marker.setIcon(looks[index]?.icon));
    }
  });

  return {
    show: (newDots) => {
      dots = newDots;
      const { getRank } = newDots;
      level = getLevel(map.getZoom() ?? 0);
      const looks = dots.getLooks(level);
      removeMarkers();
      markers = dots.places.map(
        (place, index) =>
          new google.maps.Marker({
            map,
            position: place.position,
            icon: looks[index]?.icon ?? null,
            zIndex: getRank(place),
            clickable: false,
          })
      );
    },
    remove: () => {
      zoomListener.remove();
      removeMarkers();
    },
  };
}
