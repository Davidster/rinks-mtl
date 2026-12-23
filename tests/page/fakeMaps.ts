/**
 * A fake Google Maps with the parts that the site uses. It keeps track of the camera, markers and
 * popups, and draws nothing.
 */

import { fromPixels, shiftByPixels, toPixels } from "../../src/public/mapGeometry.js";

/**
 * How the site has to draw the dots:
 * - canvas: on the vector map, like for nearly everyone
 * - raster: Google gives this device its raster map
 * - no-canvas: the vector map, but Google's canvas isn't where the site expects it
 */
export type Drawing = "canvas" | "raster" | "no-canvas";

export interface Position {
  readonly lat: number;
  readonly lng: number;
}

export interface Camera {
  readonly center: Position;
  readonly zoom: number;
}

type Listener = (event?: object) => void;

class WithEvents {
  private readonly listeners = new Map<string, Set<Listener>>();

  addListener(name: string, listener: Listener): { remove: () => void } {
    const listeners = this.listeners.get(name) ?? new Set();
    this.listeners.set(name, listeners.add(listener));
    return { remove: () => listeners.delete(listener) };
  }

  trigger(name: string, event?: object): void {
    [...(this.listeners.get(name) ?? [])].forEach((listener) => listener(event));
  }
}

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

class LatLng {
  constructor(private readonly position: Position) {}
  lat = () => this.position.lat;
  lng = () => this.position.lng;
  toJSON = () => ({ lat: this.position.lat, lng: this.position.lng });
}

function toPosition(position: LatLng | Position): Position {
  return position instanceof LatLng ? position.toJSON() : position;
}

export class FakeMap extends WithEvents {
  /** What the map object says, which can be late (see drawFrame) */
  camera: Camera;
  /** How often the camera moved. Flights move it once per frame. */
  moveCount = 0;
  readonly overlays = new Set<FakeOverlay>();
  readonly canvas: HTMLCanvasElement;
  options: Record<string, unknown> = {};

  constructor(
    readonly div: HTMLElement,
    { center, zoom, ...options }: Camera,
    readonly drawing: Drawing
  ) {
    super();
    this.camera = { center, zoom };
    this.options = options;
    this.canvas = div.ownerDocument.createElement("canvas");
    div.append(this.canvas);
  }

  getDiv = () => this.div;
  getCenter = () => new LatLng(this.camera.center);
  getZoom = () => this.camera.zoom;
  getRenderingType = () => (this.drawing === "raster" ? "RASTER" : "VECTOR");
  setOptions = (options: object) => Object.assign(this.options, options);

  /** World coordinates, which are pixels at zoom 0 */
  getProjection = () => ({
    fromLatLngToPoint: (position: LatLng | Position) => {
      const { x, y } = toPixels(toPosition(position), 0);
      return new Point(x + 128, y + 128);
    },
    fromPointToLatLng: ({ x, y }: Point) => new LatLng(fromPixels({ x: x - 128, y: y - 128 }, 0)),
  });

  getBounds = () => ({
    contains: (position: Position) => {
      const { x, y } = this.getPoint(position);
      return Math.abs(x) <= this.div.clientWidth / 2 && Math.abs(y) <= this.div.clientHeight / 2;
    },
  });

  moveCamera({ center, zoom }: { center?: LatLng | Position; zoom?: number }): void {
    const before = this.camera;
    this.moveCount++;
    this.camera = {
      center: center ? toPosition(center) : before.center,
      zoom: zoom ?? before.zoom,
    };
    if (this.camera.zoom !== before.zoom) {
      this.trigger("zoom_changed");
    }
    this.drawFrame(this.camera);
  }

  panBy(x: number, y: number): void {
    const { center, zoom } = this.camera;
    this.moveCamera({ center: shiftByPixels(center, { x, y }, zoom) });
  }

  /** Draws a frame with any camera. While zooming fast, the map object only gets it afterwards. */
  drawFrame(camera: Camera): void {
    this.overlays.forEach((overlay) => overlay.draw(camera));
  }

  /** Gets where a position is from the middle of the map, in pixels */
  getPoint(position: Position, camera = this.camera): { readonly x: number; readonly y: number } {
    const point = toPixels(position, camera.zoom);
    const center = toPixels(camera.center, camera.zoom);
    return { x: point.x - center.x, y: point.y - center.y };
  }

  /**
   * Clicks the map a number of pixels to the right of a position and below it.
   * @returns Whether the site handled it, so that Google doesn't open its own popup
   */
  press(position: Position, right = 0, below = 0): boolean {
    const { x, y } = toPixels(position, this.camera.zoom);
    const pressed = fromPixels({ x: x + right, y: y + below }, this.camera.zoom);
    let isHandled = false;
    this.trigger("click", { latLng: new LatLng(pressed), stop: () => (isHandled = true) });
    return isHandled;
  }

  hover(position: Position, right = 0, below = 0): void {
    const { x, y } = toPixels(position, this.camera.zoom);
    const latLng = new LatLng(fromPixels({ x: x + right, y: y + below }, this.camera.zoom));
    this.trigger("mousemove", { latLng });
  }
}

export class FakeMarker {
  constructor(private readonly options: Record<string, unknown>) {}
  setMap = (map: FakeMap | null) => (this.options.map = map);
  getMap = () => this.options.map ?? null;
  setPosition = (position: Position) => (this.options.position = position);
  getPosition = () => this.options.position;
  setIcon = (icon: object) => (this.options.icon = icon);
  getIcon = () => this.options.icon;
}

export class FakeInfoWindow extends WithEvents {
  isOpen = false;
  private element: HTMLElement | null = null;

  constructor(
    readonly options: { readonly headerContent: HTMLElement; readonly content: string },
    private readonly getMap: () => FakeMap
  ) {
    super();
  }

  open({ shouldFocus }: { readonly shouldFocus: boolean }): void {
    const { div } = this.getMap();
    this.element = div.ownerDocument.createElement("div");
    this.element.className = "gm-style-iw";
    this.element.dataset.shouldFocus = String(shouldFocus);
    this.element.innerHTML = this.options.content;
    this.element.prepend(this.options.headerContent);
    div.append(this.element);
    this.isOpen = true;
    this.trigger("domready");
  }

  /** Replaces what an open popup shows. Google then also triggers domready again. */
  setHeaderContent(header: HTMLElement): void {
    this.element?.firstElementChild?.replaceWith(header);
  }

  setContent(content: string): void {
    const header = this.element?.firstElementChild;
    if (this.element && header) {
      this.element.innerHTML = content;
      this.element.prepend(header);
      this.trigger("domready");
    }
  }

  close(): void {
    this.element?.remove();
    this.isOpen = false;
  }

  /** Presses the popup's own close button */
  pressClose(): void {
    this.close();
    this.trigger("closeclick");
  }
}

class FakeOverlay {
  onAdd?: () => void;
  onRemove?: () => void;
  onContextRestored?: (state: object) => void;
  onDraw?: (state: object) => void;
  private map: FakeMap | null = null;

  setMap(map: FakeMap | null): void {
    if (map) {
      this.map = map;
      map.overlays.add(this);
      // Google calls these later, not right away
      queueMicrotask(() => {
        this.onAdd?.();
        const canvas = map.drawing === "no-canvas" ? {} : map.canvas;
        this.onContextRestored?.({ gl: { canvas } });
        this.draw(map.camera);
      });
    } else {
      this.map?.overlays.delete(this);
      this.map = null;
      this.onRemove?.();
    }
  }

  requestRedraw(): void {
    queueMicrotask(() => this.map && this.draw(this.map.camera));
  }

  draw(camera: Camera): void {
    const { map } = this;
    if (!map) {
      return;
    }
    const { clientWidth, clientHeight } = map.div;
    const w = 700; // Google's camera is above the map, so nothing has a w of 1
    this.onDraw?.({
      transformer: {
        getCameraParams: () => camera,
        fromLatLngAltitude: (position: Position) => {
          const { x, y } = map.getPoint(position, camera);
          const matrix = new Float64Array(16);
          matrix[12] = (x / (clientWidth / 2)) * w;
          matrix[13] = (-y / (clientHeight / 2)) * w;
          matrix[15] = w;
          return matrix;
        },
      },
    });
  }
}

/** Everything that the site created */
export interface FakeMaps {
  readonly google: object;
  readonly maps: readonly FakeMap[];
  readonly markers: readonly FakeMarker[];
  readonly infoWindows: readonly FakeInfoWindow[];
}

export function createFakeMaps(drawing: Drawing): FakeMaps {
  const maps: FakeMap[] = [];
  const markers: FakeMarker[] = [];
  const infoWindows: FakeInfoWindow[] = [];
  const getMap = (): FakeMap => {
    const [map] = maps;
    if (!map) {
      throw new Error("The site hasn't created its map");
    }
    return map;
  };

  class SiteMap extends FakeMap {
    constructor(div: HTMLElement, options: Camera) {
      super(div, options, drawing);
      maps.push(this);
    }
  }
  class SiteMarker extends FakeMarker {
    constructor(options: Record<string, unknown>) {
      super({ ...options });
      markers.push(this);
    }
  }
  class SiteInfoWindow extends FakeInfoWindow {
    constructor(options: FakeInfoWindow["options"]) {
      super(options, getMap);
      infoWindows.push(this);
    }
  }
  return {
    google: {
      maps: {
        InfoWindow: SiteInfoWindow,
        LatLng,
        Map: SiteMap,
        Marker: SiteMarker,
        Point,
        Size,
        WebGLOverlayView: FakeOverlay,
      },
    },
    maps,
    markers,
    infoWindows,
  };
}
