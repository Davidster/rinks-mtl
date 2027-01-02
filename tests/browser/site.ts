/**
 * What the tests in real browsers share: opening the site with saved rinks, and using its map.
 */

import { fileURLToPath } from "node:url";
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { getPlaces, type Place } from "../data/places.js";
import savedRinks from "../data/rinks.json" with { type: "json" };
import type { Rink } from "../../src/public/rinkFilters.js";
import { SAVED_ON } from "../data/savedOn.js";
import type { Drawing } from "../page/fakeMaps.js";

declare global {
  interface Window {
    /** The site's map, and every marker that it created */
    testMap?: google.maps.Map;
    testMarkers?: google.maps.Marker[];
  }
}

const FUSE_FILE = fileURLToPath(import.meta.resolve("fuse.js"));

export const PLACES = getPlaces(savedRinks.fr);

function addConditions(rinks: readonly Rink[]): readonly Rink[] {
  return rinks.map((rink) => ({ ...rink, iceCondition: "Déblayée, resurfacée et arrosée" }));
}

/** Runs in the page before its own scripts: keeps the map for the tests, and forces how it draws */
function prepareMaps(drawing: Drawing): void {
  const timer = setInterval(() => {
    if (
      typeof google === "undefined" ||
      !google.maps?.Map ||
      !google.maps.Marker ||
      !google.maps.WebGLOverlayView
    ) {
      return;
    }
    clearInterval(timer);
    const markers: google.maps.Marker[] = [];
    window.testMarkers = markers;
    const { Map, Marker, WebGLOverlayView } = google.maps;

    class TestMap extends Map {
      constructor(element: HTMLElement, options?: google.maps.MapOptions) {
        super(element, drawing === "raster" ? { ...options, renderingType: "RASTER" } : options);
        window.testMap = this;
      }
    }
    class TestMarker extends Marker {
      constructor(options?: google.maps.MarkerOptions) {
        super(options);
        markers.push(this);
      }
    }
    Object.assign(google.maps, { Map: TestMap, Marker: TestMarker });

    if (drawing === "no-canvas") {
      class BrokenOverlayView extends WebGLOverlayView {
        constructor() {
          super();
          let onRestored: (state: object) => void = () => undefined;
          Object.defineProperty(this, "onContextRestored", {
            get: () => () => onRestored({ gl: { canvas: {} } }),
            set: (listener: typeof onRestored) => {
              onRestored = listener;
            },
          });
        }
      }
      Object.assign(google.maps, { WebGLOverlayView: BrokenOverlayView });
    }
  }, 1);
}

/**
 * Runs in the page before its own scripts. If someone uses the computer's keyboard during the tests, a
 * click can count as a Ctrl+click, at least in WebKit on Windows, which opens links in new tabs.
 */
function ignoreModifierKeys(): void {
  for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"]) {
    Object.defineProperty(MouseEvent.prototype, key, { get: () => false });
  }
}

export class Site {
  readonly search: Locator;
  readonly chips: Locator;
  readonly rinks: Locator;
  readonly summary: Locator;
  readonly warning: Locator;

  constructor(
    readonly page: Page,
    readonly isMobile: boolean
  ) {
    this.search = page.locator(isMobile ? "#mobile-search-input" : "#search-input");
    this.chips = page.locator(isMobile ? "#mobile-chips" : ".sidebar .filter-chips");
    this.rinks = page.locator(`${isMobile ? "#mobile-rinks-list" : "#rinks-list"} .rink`);
    this.summary = page.locator(`${isMobile ? "#mobile-list" : ".sidebar"} .results-summary`);
    const warnings = isMobile ? "#mobile-data-warnings" : ".sidebar > .data-warnings";
    this.warning = page.locator(`${warnings} .data-warning`);
  }

  /**
   * Opens the site with the saved rinks, as if they had just been saved. They all have a long
   * condition, since that takes the most space.
   * @param drawing - How the map draws the dots, or null to block Google Maps. Google has a monthly
   *   limit, so this only loads it for tests that need it.
   * @param data - How old the server's rinks are, or null if it has none, and whether the first ones have no
   *   update time
   */
  async open(
    path: string,
    drawing: Drawing | null,
    {
      ageMs = 0,
      isCityDown = false,
      areUndated = false,
    }: { ageMs?: number | null; isCityDown?: boolean; areUndated?: boolean } = {}
  ): Promise<void> {
    const age = Date.now() - SAVED_ON.getTime();
    const hasRinks = ageMs !== null;
    const prepare = (rinks: readonly Rink[]): readonly Rink[] =>
      addConditions(rinks).map((rink, index) =>
        areUndated && index < 10 ? { ...rink, lastUpdated: null, lastUpdatedRaw: "" } : rink
      );
    const status = { version: hasRinks ? "1" : null, ageMs, isCityDown, sources: [] };
    const body = JSON.stringify(
      {
        rinks: hasRinks ? { fr: prepare(savedRinks.fr), en: prepare(savedRinks.en) } : null,
        ...status,
      },
      (key, value: unknown) =>
        key === "lastUpdated" && typeof value === "string"
          ? new Date(Date.parse(value) + age).toISOString()
          : value
    );
    await this.page.route(/\/api\/rinks\?v=\w+$/, (route) =>
      route.fulfill({ contentType: "application/json", body })
    );
    await this.page.route("**/api/updates*", (route) =>
      route.fulfill({
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify(status)}\n\n`,
      })
    );
    await this.page.route("https://esm.sh/fuse.js*", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        headers: { "Access-Control-Allow-Origin": "*" },
        path: FUSE_FILE,
      })
    );
    await this.page.addInitScript(ignoreModifierKeys);
    if (drawing) {
      await this.page.addInitScript(prepareMaps, drawing);
    } else {
      // Also in tabs that the page might open
      const context = this.page.context();
      await context.route(/googleapis\.com|gstatic\.com/, (route) => route.abort());
    }
    await this.page.goto(path);
    // The page's HTML can already have the server's rinks, so wait for the saved ones
    if (hasRinks) {
      await expect(this.summary).toContainText(/\d/);
      await expect(this.rinks).toHaveCount(PLACES.length);
    } else {
      await expect(this.rinks.filter({ visible: true })).toHaveCount(0);
    }
    if (drawing) {
      await this.page.waitForFunction(
        () =>
          window.testMap?.getProjection() &&
          (document.querySelector("#map .dot-canvas") ||
            window.testMarkers?.some((marker) => marker.getMap()))
      );
    }
  }

  /** Clicks something, or taps it on phones */
  async press(target: Locator): Promise<void> {
    await (this.isMobile ? target.tap() : target.click());
  }

  /** Gets how the dots are drawn right now */
  async getDrawing(): Promise<{ map: string; canvases: number; markers: number }> {
    return this.page.evaluate(() => ({
      map: String(window.testMap?.getRenderingType()),
      canvases: document.querySelectorAll("#map .dot-canvas").length,
      markers: (window.testMarkers ?? []).filter((marker) => marker.getMap()).length,
    }));
  }

  /** Jumps to a place, and waits until the map is still. The place is then in its middle. */
  async moveMap({ lat, lng }: Pick<Place, "lat" | "lng">, zoom: number): Promise<void> {
    await this.page.evaluate(
      async ([lat, lng, zoom]) => {
        const map = window.testMap;
        if (map) {
          const isStill = new Promise((resolve) => map.addListener("idle", resolve));
          map.moveCamera({ center: { lat, lng }, zoom });
          await isStill;
        }
      },
      [lat, lng, zoom] as const
    );
  }

  /** Clicks or taps the middle of the map */
  async pressMiddleOfMap(): Promise<void> {
    const box = await this.page.locator("#map").boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await (this.isMobile ? this.page.touchscreen.tap(x, y) : this.page.mouse.click(x, y));
    }
  }
}

/** Playwright's test, with the site. Fails if the page logs an error, or contacts GoatCounter. */
export const test = base.extend<{ readonly site: Site }>({
  site: async ({ page, isMobile }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      // Tests block some requests on purpose
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) {
        errors.push(message.text());
      }
    });
    page.on("request", (request) => {
      if (/goatcounter|zgo\.at|\/count\.js/.test(request.url())) {
        errors.push(`Tests must not count visits: ${request.url()}`);
      }
    });
    await use(new Site(page, isMobile));
    expect(errors, "errors in the browser's console").toEqual([]);
  },
});

export { expect };
