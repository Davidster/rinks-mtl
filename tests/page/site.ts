/**
 * Runs the site's real page and scripts inside Node, on a simulated page (jsdom) with a fake Google
 * Maps. It has no layout, so how things look needs a real browser (see tests/browser).
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { buildSync } from "esbuild";
import type { DOMWindow, JSDOM as Jsdom } from "jsdom";
import { getLonelyPlace, getPlaces } from "../data/places.js";
import savedRinks from "../data/rinks.json" with { type: "json" };
import { SAVED_ON } from "../data/savedOn.js";
import { homePage } from "../../src/pages/home.js";
import { getParkPage } from "../../src/pages/parkPage.js";
import { getParkInPath } from "../../src/public/parkLinks.js";
import type { Rink } from "../../src/public/rinkFilters.js";
import { getClientTranslations } from "../../src/public/translations.js";
import {
  createFakeMaps,
  type Drawing,
  type FakeMap,
  type FakeMaps,
  type Position,
} from "./fakeMaps.js";
import { hideLogs } from "../unit/fakeCity.js";
import { JSDOM } from "./loadJsdom.js";

hideLogs();

/**
 * Picks some of the rinks: the open ones, some of every type, and some from all over the list. The
 * simulated page takes a tenth of a second to show them all, which adds up.
 */
function pickRinks(rinks: readonly Rink[]): readonly Rink[] {
  return rinks.filter(
    ({ isOpen, name, type }, index) =>
      isOpen ||
      index % 25 === 0 ||
      rinks.findIndex((rink) => rink.type === type) === index ||
      /Grier|Perrault/.test(name)
  );
}

const pickedRinks = { en: pickRinks(savedRinks.en), fr: pickRinks(savedRinks.fr) };

/** The rinks that the site shows in these tests */
export const RINKS = pickedRinks.fr;

/** The places that the rinks are at. Each one is a dot on the map. */
export const PLACES = getPlaces(RINKS);

/** The places of all 226 rinks, for sites opened with hasAllRinks */
export const ALL_PLACES = getPlaces(savedRinks.fr);

export const OPEN_COUNT = RINKS.filter((rink) => rink.isOpen).length;

export function getType(type: string): readonly Rink[] {
  return RINKS.filter((rink) => rink.type === type);
}

/** Counts the places that some rinks are at. The list has one card for each. */
export function countPlaces(rinks: readonly Rink[]): number {
  return getPlaces(rinks).length;
}

/** A closed place, and an open one, with room around them to click */
export const CLOSED = getLonelyPlace(PLACES, { isOpen: false });
export const OPEN = getLonelyPlace(PLACES, { isOpen: true });

/** The visitor's location, or how asking for it fails */
export type Visitor =
  | { readonly latitude: number; readonly longitude: number; readonly accuracy: number }
  | "denied"
  | "unavailable";

export interface SiteOptions {
  readonly path?: string;
  readonly isMobile?: boolean;
  /** Whether the device is in dark mode. The page's script for when it opens only runs in tests/browser. */
  readonly isDark?: boolean;
  /** Google Maps is blocked if this is null */
  readonly drawing?: Drawing | null;
  readonly visitor?: Visitor;
  /** What the browser finds after 10 seconds if it is asked for a precise location, if it differs */
  readonly preciseVisitor?: Visitor;
  /** Whether the visitor already allowed the site to locate them. Null if the browser can't tell. */
  readonly isLocationAllowed?: boolean | null;
  /** Whether the page is on HTTPS or localhost. Browsers don't give locations to others. */
  readonly isSecure?: boolean;
  /** Whether the map flies to places, rather than jump there */
  readonly isAnimated?: boolean;
  /** Whether to show all 226 rinks, which is slower */
  readonly hasAllRinks?: boolean;
  /** The rinks that the server puts in the page's HTML, which is slower */
  readonly rinksInHtml?: readonly Rink[];
  /** Whether this is the live site, which counts its visits once loadGoatCounter is called */
  readonly isLive?: boolean;
  /** The page that the visitor came from */
  readonly referrer?: string;
  /** How the server is when the page opens */
  readonly server?: Partial<FakeServer>;
}

/** What our server has and says. Tests can change it while the page is open. */
export interface FakeServer {
  rinks: { readonly en: readonly Rink[]; readonly fr: readonly Rink[] } | null;
  /** How long ago the server got the rinks from the city's site */
  ageMs: number;
  isCityDown: boolean;
  /** The same for the sources that aren't like that */
  sources: Readonly<Record<string, { readonly ageMs: number; readonly isCityDown: boolean }>>;
  /** Whether the page can reach the server */
  isReachable: boolean;
  /** How long downloading the rinks takes */
  downloadMs: number;
}

/** The page's connection to /api/updates */
class FakeEventSource {
  static readonly CLOSED = 2;
  readyState = 0;
  onmessage: ((event: { readonly data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close = () => (this.readyState = FakeEventSource.CLOSED);
}

const MOBILE_LAYOUT = "(max-width: 768px)";
const DARK_MODE = "(prefers-color-scheme: dark)";

const PIXEL_RATIO = 2;
const CHIPS_BOTTOM = 110;

const LIVE_ORIGIN = "https://patinou.ca";

/** What the server says that the scripts' version is */
const VERSION = "0123abcd";

/** GoatCounter's real script */
const countScript = new Script(
  readFileSync(new URL("../../src/public/count.js", import.meta.url), "utf8")
);

/** The site's scripts in one piece, so that every test can start them over without compiling them */
const siteScripts = compileSiteScripts();

function compileSiteScripts(): Script {
  const folder = fileURLToPath(new URL("../../src/public/", import.meta.url));
  const [output] = buildSync({
    stdin: { contents: `import "./home.ts"; import "./map.ts";`, resolveDir: folder },
    bundle: true,
    format: "iife",
    sourcemap: "inline", // So that errors point to the right line
    write: false,
  }).outputFiles;
  assert.ok(output);
  return new Script(output.text, { filename: join(folder, "site-scripts.js") });
}

/** A canvas that only remembers which pictures are on it, and where */
class FakeContext {
  font = "";
  pictures: { readonly source: object; readonly x: number; readonly y: number }[] = [];
  measureText = (text: string) => ({
    width: text.length * 7,
    fontBoundingBoxAscent: 900,
    fontBoundingBoxDescent: 200,
    actualBoundingBoxAscent: 700,
  });
  clearRect = () => {
    this.pictures = [];
    this.cutCount = 0;
  };
  drawImage = (source: object, x: number, y: number) => {
    assert.equal(this.globalCompositeOperation, "source-over", "Or it would erase");
    this.pictures.push({ source, x, y });
  };
  /** How many dots cut off a bit of those under them */
  cutCount = 0;
  globalCompositeOperation = "source-over";
  beginPath = () => undefined;
  arc = () => undefined;
  fill = () => {
    assert.equal(this.globalCompositeOperation, "destination-out");
    this.cutCount++;
  };
}

/** A dot's picture, and where the dot is in it */
interface Picture {
  readonly svg: string;
  readonly dotX: number;
  readonly dotY: number;
}

export class Site {
  readonly document: Document;
  private readonly contexts = new Map<object, FakeContext>();
  private readonly pictures = new Map<object, Picture>();
  /** What the page knows about the screen and device, and what it does when that changes */
  private readonly media: Record<string, boolean> = {};
  private readonly mediaListeners: { readonly query: string; readonly listener: () => void }[] = [];
  private connections: FakeEventSource[] = [];
  /** The addresses that the page sent visits to */
  readonly beacons: string[] = [];
  /** The addresses that the page connected to for updates */
  readonly connectionUrls: string[] = [];
  /** How often the page downloaded the rinks */
  downloadCount = 0;
  /** How often the page asked the browser for the visitor's location */
  locationRequestCount = 0;

  private constructor(
    private readonly t: TestContext,
    private readonly dom: Jsdom,
    private readonly window: DOMWindow,
    private isMobile: boolean,
    private readonly fakeMaps: FakeMaps | null,
    private readonly server: FakeServer
  ) {
    this.document = window.document;
  }

  static async open(
    t: TestContext,
    {
      path = "/fr",
      isMobile = false,
      isDark = false,
      drawing = "canvas",
      visitor = "unavailable",
      preciseVisitor,
      isLocationAllowed = false,
      isSecure = true,
      isAnimated = false,
      hasAllRinks = false,
      rinksInHtml,
      isLive = false,
      referrer,
      server = {},
    }: SiteOptions = {}
  ): Promise<Site> {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: SAVED_ON });
    const lang = path.startsWith("/en") ? "en" : "fr";
    const [pathname = ""] = path.split("?", 1);
    const query = path.slice(pathname.length);
    const address = getParkInPath(pathname, getClientTranslations(lang));
    // The server's page also has the park's details, unless it has no rinks yet
    const park =
      address && server.rinks !== null ? getParkPage(pickedRinks, lang, address, query) : null;
    const html = homePage(lang, { rinks: rinksInHtml, query, park, isLive }).replace(
      /<style>[\s\S]*?<\/style>/,
      ""
    ); // Slow to read, and unused
    const dom = new JSDOM(html, {
      url: `${isLive ? LIVE_ORIGIN : "http://localhost:8080"}${path}`,
      ...(referrer === undefined ? {} : { referrer }),
      ...(isLive ? { runScripts: "outside-only" } : {}), // For loadGoatCounter
    });
    dom.window.document.documentElement.classList.toggle("dark", isDark);
    const site = new Site(t, dom, dom.window, isMobile, drawing ? createFakeMaps(drawing) : null, {
      rinks: hasAllRinks ? savedRinks : pickedRinks,
      ageMs: 0,
      isCityDown: false,
      sources: {},
      isReachable: true,
      downloadMs: 0,
      ...server,
    });
    site.media[DARK_MODE] = isDark;
    site.fakeBrowser({ lang, visitor, preciseVisitor, isLocationAllowed, isSecure, isAnimated });

    siteScripts.runInThisContext();
    await site.settle();
    return site;
  }

  /** Makes the page's window and what jsdom lacks available to the site's scripts */
  private fakeBrowser({
    lang,
    visitor,
    preciseVisitor,
    isLocationAllowed,
    isSecure,
    isAnimated,
  }: Required<Pick<SiteOptions, "visitor" | "isLocationAllowed" | "isSecure" | "isAnimated">> & {
    readonly lang: string;
    readonly preciseVisitor: Visitor | undefined;
  }): void {
    const { window, isMobile, contexts, connectionUrls, media } = this;
    const define = (target: object, values: object): void => {
      for (const [name, value] of Object.entries(values)) {
        Object.defineProperty(target, name, { value, configurable: true, writable: true });
      }
    };

    Object.assign(media, {
      [MOBILE_LAYOUT]: isMobile,
      "(pointer: coarse)": isMobile,
      "(hover: hover)": !isMobile,
      "(prefers-reduced-motion: reduce)": !isAnimated,
    });
    let time = 0;
    define(window, {
      __LANG__: lang,
      __VERSION__: VERSION,
      devicePixelRatio: PIXEL_RATIO,
      innerWidth: isMobile ? 390 : 1280,
      isSecureContext: isSecure,
      // Only for the search box's font. jsdom's own goes through all of its default styles.
      getComputedStyle: () => ({ fontSize: "16px", fontFamily: "sans-serif" }),
      matchMedia: (query: string) => {
        assert.ok(query in media, `Unknown media query: ${query}`);
        return {
          get matches() {
            return media[query];
          },
          addEventListener: (_type: string, listener: () => void) =>
            this.mediaListeners.push({ query, listener }),
        };
      },
      // Frames come right after each other, but think that 50 ms passed
      requestAnimationFrame: (callback: (time: number) => void) =>
        void nextTurn().then(() => callback((time += 50))),
    });
    define(window.navigator, {
      sendBeacon: (url: string) => this.beacons.push(url) > 0,
      geolocation: {
        getCurrentPosition: (
          onFound: (found: object) => void,
          onError: (e: object) => void,
          { enableHighAccuracy }: PositionOptions
        ) => {
          this.locationRequestCount++;
          const answer = (found: Visitor): void =>
            typeof found === "string"
              ? onError({ code: found === "denied" ? 1 : 2, PERMISSION_DENIED: 1 })
              : onFound({ coords: found });
          if (enableHighAccuracy && preciseVisitor) {
            setTimeout(() => answer(preciseVisitor), 10_000);
          } else {
            answer(visitor);
          }
        },
      },
      permissions: {
        query: ({ name }: { readonly name: string }) => {
          assert.equal(name, "geolocation");
          return isLocationAllowed === null
            ? Promise.reject(new TypeError("Unknown permission"))
            : Promise.resolve({ state: isLocationAllowed ? "granted" : "prompt" });
        },
      },
    });
    define(window.document, { visibilityState: "visible" });
    define(window.HTMLImageElement.prototype, { decode: () => Promise.resolve() });
    define(window.HTMLCanvasElement.prototype, {
      getContext(this: object) {
        const context = contexts.get(this) ?? new FakeContext();
        contexts.set(this, context);
        return context;
      },
    });

    // The sizes that the scripts ask for
    const width = isMobile ? 390 : 900;
    const mapSize = { left: isMobile ? 0 : 380, top: 0, width, height: 700 };
    const sizeMap = (map: Element): void =>
      define(map, {
        clientWidth: width,
        clientHeight: mapSize.height,
        getBoundingClientRect: () => mapSize,
      });
    const firstMap = this.get("#map");
    sizeMap(firstMap);
    // The page replaces the map's element when its colors change
    define(window.Element.prototype, {
      replaceWith(this: Element, newMap: Element) {
        assert.equal(newMap.id, "map");
        sizeMap(newMap);
        this.parentNode?.replaceChild(newMap, this);
      },
    });
    define(this.get("#mobile-chips"), {
      getBoundingClientRect: () => ({ bottom: isMobile ? CHIPS_BOTTOM : 0 }),
    });
    define(this.get("#mobile-list-sheet"), { offsetTop: 154, offsetHeight: 600 });
    define(this.get("#mobile-list-sheet .sheet-handle"), { offsetHeight: isMobile ? 12 : 0 });
    define(this.get("#mobile-list-header"), { offsetTop: 12, offsetHeight: 48 });
    define(this.get("#details"), { offsetTop: 154, offsetHeight: 600 });
    define(this.get("#details .sheet-handle"), { offsetHeight: isMobile ? 4 : 0 });

    const { AbortController, document, Element, Event, HTMLElement, navigator, Node } = window;
    const { HTMLInputElement, HTMLSelectElement } = window;
    const connect = (connection: FakeEventSource): void => {
      this.connections.push(connection);
      queueMicrotask(() => this.tellPage(connection));
    };
    define(globalThis, {
      ...{ AbortController, document, Element, Event, HTMLElement, navigator, Node, window },
      ...{ HTMLInputElement, HTMLSelectElement },
      fetch: (url: string) => {
        assert.equal(url, `/api/rinks?v=${VERSION}`);
        this.downloadCount++;
        const response = Response.json({ rinks: this.server.rinks, ...this.status });
        const download = (): Promise<Response> =>
          this.server.isReachable
            ? Promise.resolve(response)
            : Promise.reject(new TypeError("Failed to fetch"));
        const { downloadMs } = this.server;
        return downloadMs === 0
          ? download()
          : new Promise((resolve) => setTimeout(resolve, downloadMs)).then(download);
      },
      EventSource: class extends FakeEventSource {
        constructor(url: string) {
          super();
          connectionUrls.push(url);
          connect(this);
        }
      },
      google: this.fakeMaps?.google,
    });
    if (!this.fakeMaps) {
      Reflect.deleteProperty(globalThis, "google"); // The site checks whether it exists
    }
  }

  /** Finishes loading GoatCounter's script, which the page doesn't wait for */
  loadGoatCounter(): void {
    const element = this.get("script[data-goatcounter]");
    countScript.runInContext(this.dom.getInternalVMContext());
    element.dispatchEvent(new this.window.Event("load"));
  }

  private get status(): object {
    const { rinks, ageMs, isCityDown, sources } = this.server;
    const cities = new Map(rinks?.fr.map(({ source, city }) => [source, city]));
    return {
      version: rinks && JSON.stringify(rinks),
      ageMs: rinks && ageMs,
      isCityDown,
      sources: [...cities].map(([source, name]) => ({
        ...{ source, name, ageMs, isCityDown },
        ...sources[source],
      })),
    };
  }

  /** Sends the server's status over a connection, or breaks it if the server isn't reachable */
  private tellPage(connection: FakeEventSource): void {
    if (connection.readyState === FakeEventSource.CLOSED) {
      return;
    }
    if (this.server.isReachable) {
      connection.readyState = 1;
      connection.onmessage?.({ data: JSON.stringify(this.status) });
    } else {
      connection.readyState = 0;
      connection.onerror?.();
    }
  }

  /** Changes something about the server, which then tells the page */
  async updateServer(changes: Partial<FakeServer>): Promise<void> {
    Object.assign(this.server, changes);
    this.connections.forEach((connection) => this.tellPage(connection));
    await this.settle();
  }

  /** How many connections to the server the page has open */
  get connectionCount(): number {
    return this.connections.filter(({ readyState }) => readyState !== FakeEventSource.CLOSED)
      .length;
  }

  /** Changes to another tab, or back */
  async setVisible(isVisible: boolean): Promise<void> {
    Object.assign(this.document, { visibilityState: isVisible ? "visible" : "hidden" });
    this.document.dispatchEvent(new this.window.Event("visibilitychange"));
    await this.settle();
  }

  /** The warning above the list, or "" */
  get warning(): string {
    const list = this.isMobile ? "#mobile-list" : ".sidebar";
    return this.get(`${list} .data-warnings`).textContent?.trim() ?? "";
  }

  /** Lets some time pass, for the site only, and then waits for what it started */
  async settle(ms = 1): Promise<void> {
    for (let turn = 0; turn < 10; turn++) {
      await nextTurn();
    }
    this.t.mock.timers.tick(ms);
    for (let turn = 0; turn < 10; turn++) {
      await nextTurn();
    }
  }

  get(selector: string): HTMLElement {
    const element = this.document.querySelector<HTMLElement>(selector);
    assert.ok(element, `${selector} is on the page`);
    return element;
  }

  getAll(selector: string): readonly HTMLElement[] {
    return [...this.document.querySelectorAll<HTMLElement>(selector)];
  }

  /** Changes between the layouts for phones and computers, like turning a tablet does */
  async changeLayout(): Promise<void> {
    this.isMobile = !this.isMobile;
    this.changeMedia(MOBILE_LAYOUT);
    await this.settle();
  }

  /** Switches the device between light and dark mode. The page waits half a second to follow it. */
  changeColorScheme(): void {
    this.changeMedia(DARK_MODE);
  }

  private changeMedia(changed: string): void {
    this.media[changed] = !this.media[changed];
    this.mediaListeners.forEach(({ query, listener }) => query === changed && listener());
  }

  /** Adds the prefix that the mobile version of an element has in its id */
  id(name: string): string {
    return `#${this.isMobile ? "mobile-" : ""}${name}`;
  }

  get query(): string {
    return decodeURIComponent(this.window.location.search);
  }

  get path(): string {
    return this.window.location.pathname;
  }

  /** How many pages the visit added to the browser's history, with the first one */
  get historyLength(): number {
    return this.window.history.length;
  }

  /** Presses the browser's back button, or its forward button */
  async goBack({ isForward = false } = {}): Promise<void> {
    this.window.history.go(isForward ? 1 : -1);
    await this.settle();
    await this.settle();
  }

  async press(target: string | HTMLElement): Promise<void> {
    (typeof target === "string" ? this.get(target) : target).click();
    await this.settle();
    await this.settle(); // Closing a park goes back in the history, which takes a moment
  }

  /**
   * Clicks a link while holding a key.
   * @returns Whether the site handled it, rather than leave it to the browser
   */
  clickWith(selector: string, key: string): boolean {
    let isHandled = false;
    const stop = (event: Event): void => {
      isHandled = event.defaultPrevented;
      event.preventDefault(); // The simulated browser can't open links
    };
    this.window.addEventListener("click", stop, { once: true });
    this.get(selector).dispatchEvent(
      new this.window.MouseEvent("click", { bubbles: true, cancelable: true, [key]: true })
    );
    return isHandled;
  }

  async pressKey(key: string): Promise<void> {
    const event = new this.window.KeyboardEvent("keydown", { key, bubbles: true });
    (this.document.activeElement ?? this.document.body).dispatchEvent(event);
    await this.settle();
  }

  /** Types in the search box, and waits as long as the site does before searching */
  async search(text: string): Promise<void> {
    const input = this.get(this.id("search-input"));
    input.focus();
    Object.assign(input, { value: text });
    input.dispatchEvent(new this.window.Event("input", { bubbles: true }));
    await this.settle(300);
  }

  /**
   * Drags something up or down with a finger.
   * @param speed - In pixels per millisecond
   */
  async drag(selector: string, distance: number, speed: number): Promise<void> {
    const element = this.get(selector);
    const steps = 10;
    const send = (type: string, step: number): void => {
      const event = new this.window.Event(type, { bubbles: true, cancelable: true });
      const touch = { clientX: 100, clientY: 400 + (distance * step) / steps };
      Object.defineProperties(event, {
        touches: { value: type === "touchend" ? [] : [touch] },
        timeStamp: { value: (Math.abs(distance) * step) / steps / speed },
      });
      element.dispatchEvent(event);
    };
    send("touchstart", 0);
    for (let step = 1; step <= steps; step++) {
      send("touchmove", step);
    }
    send("touchend", steps);
    await this.settle(200);
  }

  /** The cards in the list, one per park */
  get cards(): readonly HTMLElement[] {
    return this.getAll(`${this.id("rinks-list")} .rink`);
  }

  get cardNames(): readonly string[] {
    return this.cards.map((card) => card.querySelector(".rink-name")?.textContent?.trim() ?? "");
  }

  /** The line above the list, like "3 ouvertes 223 fermées" */
  get summary(): string {
    const list = this.isMobile ? "#mobile-list" : ".sidebar";
    return this.get(`${list} .results-summary`).textContent?.trim() ?? "";
  }

  get isListOpen(): boolean {
    return this.document.body.classList.contains("list-open");
  }

  /** Whether the list is halfway up on phones */
  get isListHalf(): boolean {
    return this.document.body.classList.contains("list-half");
  }

  get map(): FakeMap {
    const map = this.fakeMaps?.maps.at(-1);
    assert.ok(map, "The site created its map");
    return map;
  }

  /** How many maps the page has loaded. Google charges for each one after the free ones. */
  get mapCount(): number {
    return this.fakeMaps?.maps.length ?? 0;
  }

  /** The markers on the map */
  get markers() {
    return this.fakeMaps?.markers.filter((marker) => marker.getMap()) ?? [];
  }

  /** The name of the park whose details are open, or null */
  get park(): string | null {
    const isOpen = this.document.body.classList.contains("details-open");
    return isOpen ? this.get(".park-name").textContent : null;
  }

  /** The text of the details that are open, with plain spaces */
  get parkText(): string {
    assert.ok(this.park);
    return this.get(".park").textContent?.replace(/\s+/g, " ").trim() ?? "";
  }

  /** Whether the details are pulled down on phones, so that only the park's name shows */
  get isParkLow(): boolean {
    return this.document.body.classList.contains("details-low");
  }

  /** Whether the details are pulled all the way up on phones */
  get isParkFull(): boolean {
    return this.document.body.classList.contains("details-full");
  }

  /** Clicks near a place on the map while it is shown up close */
  async pressNear(place: Position, right = 0, below = 0): Promise<boolean> {
    this.map.moveCamera({ center: place, zoom: 15 });
    await this.settle();
    const isHandled = this.map.press(place, right, below);
    await this.settle();
    return isHandled;
  }

  /** Gets where the canvas has dots, from the middle of the map in CSS pixels */
  getCanvasDots(): readonly { readonly x: number; readonly y: number; readonly svg: string }[] {
    const canvas = this.document.querySelector<HTMLCanvasElement>("#map .dot-canvas");
    const context = canvas && this.contexts.get(canvas);
    if (!canvas || !context) {
      return [];
    }
    return context.pictures.flatMap(({ source, x, y }) => {
      if (this.contexts.get(source)?.pictures.length === 0) {
        return []; // It is blank (see loseCanvases)
      }
      const { svg, dotX, dotY } = this.readPicture(source);
      return [
        {
          x: (x + dotX * PIXEL_RATIO - canvas.width / 2) / PIXEL_RATIO,
          y: (y + dotY * PIXEL_RATIO - canvas.height / 2) / PIXEL_RATIO,
          svg,
        },
      ];
    });
  }

  /** How many of the canvas's dots cut off a bit of those under them */
  get cutCount(): number {
    const canvas = this.document.querySelector("#map .dot-canvas");
    return (canvas && this.contexts.get(canvas)?.cutCount) ?? 0;
  }

  /** Makes every canvas blank, like when a phone that needs memory restarts its graphics */
  async loseCanvases(): Promise<void> {
    this.pictures.clear();
    this.contexts.forEach((context) => context.clearRect());
    for (const canvas of [...this.contexts.keys()]) {
      if (canvas instanceof this.window.HTMLCanvasElement) {
        canvas.dispatchEvent(new this.window.Event("contextrestored"));
      }
    }
    await this.settle();
  }

  /** Reads one of the pictures on the canvas, which is a smaller canvas with one SVG on it */
  private readPicture(source: object): Picture {
    const known = this.pictures.get(source);
    if (known) {
      return known;
    }
    const image = this.contexts.get(source)?.pictures[0]?.source;
    assert.ok(image && "src" in image);
    const svg = decodeURIComponent(String(image.src));
    // The tip of a pin, or the middle of a dot. The circles of its shadow are see-through.
    const [, dotX, dotY] =
      svg.match(/ d="M([\d.]+) ([\d.]+)L/) ??
      svg.match(/cx="([\d.]+)" cy="([\d.]+)" r="[\d.]+" fill="#\w+"\/>/) ??
      [];
    const picture = { svg, dotX: Number(dotX), dotY: Number(dotY) };
    this.pictures.set(source, picture);
    return picture;
  }
}
