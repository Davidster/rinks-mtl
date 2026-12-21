/**
 * Smooth "fly to" camera animation for Google Maps.
 *
 * Only vector maps are animated: they load the map while the zoom is changing, whereas raster
 * maps would mostly be blank during the flight. Raster maps jump to the destination instead.
 */

// How much the camera zooms out while travelling (higher = zooms out more)
const CURVE = 1.42;
const MS_PER_PATH_UNIT = 400;
const MIN_DURATION_MS = 400;
const MAX_DURATION_MS = 2000;

interface FlightPath {
  readonly length: number;
  /** Gets the fraction of the distance travelled and the zoom change at a point on the path. */
  readonly at: (s: number) => { readonly travelled: number; readonly zoomDelta: number };
}

interface FlightCallbacks {
  /** Called every time the view has changed significantly during the flight. */
  readonly onViewChange: () => void;
  /** Called once the map is at the destination (not if cancelled). */
  readonly onArrive: () => void;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
}

/**
 * Computes a path that zooms out, pans and zooms back in at a constant perceived speed.
 * See "Smooth and efficient zooming and panning" (van Wijk & Nuij, 2003).
 * @param viewportSize - Size of the viewport in pixels
 * @param distance - Distance to travel in pixels at the starting zoom
 * @param zoomDelta - Difference between the final and starting zoom
 */
function createFlightPath(viewportSize: number, distance: number, zoomDelta: number): FlightPath {
  const w0 = viewportSize;
  const w1 = viewportSize / 2 ** zoomDelta;

  // Not going anywhere: only the zoom changes
  if (distance < 1) {
    const length = Math.abs(Math.log(w1 / w0)) / CURVE;
    return {
      length,
      at: (s) => {
        const progress = length === 0 ? 1 : s / length;
        return { travelled: progress, zoomDelta: zoomDelta * progress };
      },
    };
  }

  const curve2 = CURVE * CURVE;
  const travel2 = curve2 * curve2 * distance * distance;
  const r0 = -Math.asinh((w1 * w1 - w0 * w0 + travel2) / (2 * w0 * curve2 * distance));
  const r1 = -Math.asinh((w1 * w1 - w0 * w0 - travel2) / (2 * w1 * curve2 * distance));

  return {
    length: (r1 - r0) / CURVE,
    at: (s) => {
      const r = CURVE * s + r0;
      const panned = (w0 * (Math.cosh(r0) * Math.tanh(r) - Math.sinh(r0))) / curve2;
      return {
        travelled: panned / distance,
        zoomDelta: Math.log2(Math.cosh(r) / Math.cosh(r0)),
      };
    },
  };
}

/**
 * Animates the map to a location. Stops early if the user starts interacting with the map.
 * @returns Function that cancels the animation
 */
export function flyTo(
  map: google.maps.Map,
  center: google.maps.LatLngLiteral,
  zoom: number,
  { onViewChange, onArrive }: FlightCallbacks
): () => void {
  const flight = new AbortController();
  const { signal } = flight;
  const cancel = (): void => flight.abort();
  const arrive = (): void => {
    flight.abort();
    map.moveCamera({ center, zoom });
    onArrive();
  };

  const viewport = map.getDiv();
  const startZoom = map.getZoom();
  const startCenter = map.getCenter();
  const projection = map.getProjection();
  const start = startCenter && projection?.fromLatLngToPoint(startCenter);
  const end = projection?.fromLatLngToPoint(center);
  const canAnimate =
    map.getRenderingType() === "VECTOR" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!canAnimate || startZoom === undefined || !projection || !start || !end) {
    arrive();
    return cancel;
  }

  for (const eventName of ["pointerdown", "wheel", "keydown"]) {
    viewport.addEventListener(eventName, cancel, { capture: true, passive: true, signal });
  }

  const viewportSize = Math.max(viewport.clientWidth, viewport.clientHeight);
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  const path = createFlightPath(viewportSize, distance * 2 ** startZoom, zoom - startZoom);
  const duration = Math.min(
    MAX_DURATION_MS,
    Math.max(MIN_DURATION_MS, path.length * MS_PER_PATH_UNIT)
  );
  let startTime: number | null = null;
  let lastView = { travelled: 0, zoom: startZoom };

  const step = (now: number): void => {
    if (signal.aborted) {
      return;
    }
    startTime ??= now;
    const t = (now - startTime) / duration;
    if (t >= 1) {
      arrive();
      return;
    }

    const { travelled, zoomDelta } = path.at(easeInOut(t) * path.length);
    const view = { travelled, zoom: startZoom + zoomDelta };
    const point = new google.maps.Point(
      start.x + (end.x - start.x) * travelled,
      start.y + (end.y - start.y) * travelled
    );
    map.moveCamera({ center: projection.fromPointToLatLng(point) ?? center, zoom: view.zoom });

    const pannedPixels = (travelled - lastView.travelled) * distance * 2 ** view.zoom;
    if (Math.abs(view.zoom - lastView.zoom) >= 1 || pannedPixels >= viewportSize / 2) {
      lastView = view;
      onViewChange();
    }
    window.requestAnimationFrame(step);
  };
  window.requestAnimationFrame(step);

  return cancel;
}
