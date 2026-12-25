/**
 * Runs the site's real page and scripts inside Node, on a simulated page (jsdom) with a fake Google
 * Maps. It has no layout, so how things look needs a real browser (see tests/browser).
 */

import assert from "node:assert/strict";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { buildSync } from "esbuild";
import type { DOMWindow } from "jsdom";
import { getLonelyPlace, getPlaces } from "../data/places.js";
import savedRinks from "../data/rinks.json" with { type: "json" };
import { SAVED_ON } from "../data/savedOn.js";
import { homePage } from "../../src/pages/home.js";
import type { Rink } from "../../src/public/rinkFilters.js";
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

export function countType(type: string): number {
  return RINKS.filter((rink) => rink.type === type).length;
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
  /** Google Maps is blocked if this is null */
  readonly drawing?: Drawing | null;
  readonly visitor?: Visitor;
  /** Whether the map flies to places, rather than jump there */
  readonly isAnimated?: boolean;
  /** Whether to show all 226 rinks, which is slower */
  readonly hasAllRinks?: boolean;
  /** The rinks that are already in the page's HTML */
  readonly rinksInHtml?: readonly Rink[];
  /** How the server is when the page opens */
  readonly server?: Partial<FakeServer>;
}

/** What our server has and says. Tests can change it while the page is open. */
export interface FakeServer {
  rinks: { readonly en: readonly Rink[]; readonly fr: readonly Rink[] } | null;
  /** How long ago the server got the rinks from the city's site */
  ageMs: number;
  isCityDown: boolean;
  /** Whether the page can reach the server */
  isReachable: boolean;
}

/** The page's connection to /api/updates */
class FakeEventSource {
  static readonly CLOSED = 2;
  readyState = 0;
  onmessage: ((event: { readonly data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close = () => (this.readyState = FakeEventSource.CLOSED);
}

const PIXEL_RATIO = 2;
const CHIPS_BOTTOM = 110;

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
  clearRect = () => (this.pictures = []);
  drawImage = (source: object, x: number, y: number) => this.pictures.push({ source, x, y });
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
  private readonly layoutListeners: (() => void)[] = [];
  private connections: FakeEventSource[] = [];
  /** How often the page downloaded the rinks */
  downloadCount = 0;

  private constructor(
    private readonly t: TestContext,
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
      drawing = "canvas",
      visitor = "unavailable",
      isAnimated = false,
      hasAllRinks = false,
      rinksInHtml = [],
      server = {},
    }: SiteOptions = {}
  ): Promise<Site> {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: SAVED_ON });
    const lang = path.startsWith("/en") ? "en" : "fr";
    const html = homePage(lang, rinksInHtml).replace(/<style>[\s\S]*?<\/style>/, ""); // Slow to read, and unused
    const { window } = new JSDOM(html, { url: `http://localhost:8080${path}` });
    const site = new Site(t, window, isMobile, drawing ? createFakeMaps(drawing) : null, {
      rinks: hasAllRinks ? savedRinks : pickedRinks,
      ageMs: 0,
      isCityDown: false,
      isReachable: true,
      ...server,
    });
    site.fakeBrowser({ lang, visitor, isAnimated });

    siteScripts.runInThisContext();
    await site.settle();
    return site;
  }

  /** Makes the page's window and what jsdom lacks available to the site's scripts */
  private fakeBrowser({
    lang,
    visitor,
    isAnimated,
  }: Required<Pick<SiteOptions, "visitor" | "isAnimated">> & { readonly lang: string }): void {
    const { window, isMobile, contexts } = this;
    const define = (target: object, values: object): void => {
      for (const [name, value] of Object.entries(values)) {
        Object.defineProperty(target, name, { value, configurable: true, writable: true });
      }
    };

    const media: Record<string, boolean> = {
      "(max-width: 768px)": isMobile,
      "(pointer: coarse)": isMobile,
      "(hover: hover)": !isMobile,
      "(prefers-reduced-motion: reduce)": !isAnimated,
    };
    let time = 0;
    define(window, {
      __LANG__: lang,
      devicePixelRatio: PIXEL_RATIO,
      innerWidth: isMobile ? 390 : 1280,
      isSecureContext: true,
      matchMedia: (query: string) => {
        assert.ok(query in media, `Unknown media query: ${query}`);
        return {
          get matches() {
            return media[query];
          },
          addEventListener: (_type: string, listener: () => void) =>
            this.layoutListeners.push(() => {
              media[query] = !media[query];
              listener();
            }),
        };
      },
      // Frames come right after each other, but think that 50 ms passed
      requestAnimationFrame: (callback: (time: number) => void) =>
        void nextTurn().then(() => callback((time += 50))),
    });
    define(window.navigator, {
      geolocation: {
        getCurrentPosition: (onFound: (found: object) => void, onError: (e: object) => void) =>
          typeof visitor === "string"
            ? onError({ code: visitor === "denied" ? 1 : 2, PERMISSION_DENIED: 1 })
            : onFound({ coords: visitor }),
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
    const map = this.get("#map");
    define(map, { clientWidth: width, clientHeight: 700 });
    define(map, {
      getBoundingClientRect: () => ({ left: isMobile ? 0 : 380, top: 0, width, height: 700 }),
    });
    define(this.get("#mobile-chips"), {
      getBoundingClientRect: () => ({ bottom: isMobile ? CHIPS_BOTTOM : 0 }),
    });
    define(this.get("#mobile-list-sheet"), { offsetHeight: 600 });
    define(this.get("#mobile-list-sheet .sheet-handle"), { offsetHeight: isMobile ? 12 : 0 });
    define(this.get("#mobile-list-header"), { offsetTop: 12, offsetHeight: 48 });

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
        assert.equal(url, "/api/rinks");
        this.downloadCount++;
        const { rinks, isReachable } = this.server;
        return isReachable
          ? Promise.resolve(Response.json({ rinks, ...this.status }))
          : Promise.reject(new TypeError("Failed to fetch"));
      },
      EventSource: class extends FakeEventSource {
        constructor(url: string) {
          super();
          assert.equal(url, "/api/updates");
          connect(this);
        }
      },
      google: this.fakeMaps?.google,
    });
    if (!this.fakeMaps) {
      Reflect.deleteProperty(globalThis, "google"); // The site checks whether it exists
    }
  }

  private get status(): object {
    const { rinks, ageMs, isCityDown } = this.server;
    return {
      version: rinks && JSON.stringify(rinks),
      ageMs: rinks && ageMs,
      isCityDown,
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
    this.layoutListeners.forEach((change) => change());
    await this.settle();
  }

  /** Adds the prefix that the mobile version of an element has in its id */
  id(name: string): string {
    return `#${this.isMobile ? "mobile-" : ""}${name}`;
  }

  get query(): string {
    return decodeURIComponent(this.window.location.search);
  }

  /** Follows a link to the same page, like the back button does */
  async goBack(query: string): Promise<void> {
    this.window.history.replaceState({}, "", `/fr${query}`);
    this.window.dispatchEvent(new this.window.Event("popstate"));
    await this.settle();
  }

  async press(target: string | HTMLElement): Promise<void> {
    (typeof target === "string" ? this.get(target) : target).click();
    await this.settle();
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

  /** The rinks in the list */
  get rinks(): readonly HTMLElement[] {
    return this.getAll(`${this.id("rinks-list")} .rink`);
  }

  get rinkNames(): readonly string[] {
    return this.rinks.map((rink) => rink.querySelector(".rink-name")?.textContent?.trim() ?? "");
  }

  /** The line above the list, like "3 ouvertes 223 fermées" */
  get summary(): string {
    const list = this.isMobile ? "#mobile-list" : ".sidebar";
    return this.get(`${list} .results-summary`).textContent?.trim() ?? "";
  }

  get isListOpen(): boolean {
    return this.document.body.classList.contains("list-open");
  }

  get map(): FakeMap {
    const map = this.fakeMaps?.maps[0];
    assert.ok(map, "The site created its map");
    return map;
  }

  /** The markers on the map */
  get markers() {
    return this.fakeMaps?.markers.filter((marker) => marker.getMap()) ?? [];
  }

  /** The names on the popups that are open */
  get popups(): readonly string[] {
    return this.getAll("#map .gm-style-iw h2").map((name) => name.textContent ?? "");
  }

  async closePopup(): Promise<void> {
    this.fakeMaps?.infoWindows.find(({ isOpen }) => isOpen)?.pressClose();
    await this.settle();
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
    return context.pictures.map(({ source, x, y }) => {
      const { svg, dotX, dotY } = this.readPicture(source);
      return {
        x: (x + dotX * PIXEL_RATIO - canvas.width / 2) / PIXEL_RATIO,
        y: (y + dotY * PIXEL_RATIO - canvas.height / 2) / PIXEL_RATIO,
        svg,
      };
    });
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
    const [, dotX, dotY] = svg.match(/cx="([\d.]+)" cy="([\d.]+)"/) ?? [];
    const picture = { svg, dotX: Number(dotX), dotY: Number(dotY) };
    this.pictures.set(source, picture);
    return picture;
  }
}
