/**
 * Gets the rinks from our server, and gets them again whenever they change. The server only tells the
 * page that there is something new (server-sent events), so nothing is downloaded for no reason.
 */

import type { Rink } from "./rinkFilters.js";

export interface RinksByLanguage {
  readonly en: readonly Rink[];
  readonly fr: readonly Rink[];
}

/** How fresh the rinks of one source are. The type is also in services/allRinks.ts. */
export interface SourceStatus {
  readonly source: string;
  readonly name: string;
  readonly ageMs: number;
  readonly isCityDown: boolean;
}

/** What the server says about its copy of the rinks. The type is also in services/allRinks.ts. */
interface ServerStatus {
  /** Changes when the rinks do. Null if the server has none. */
  readonly version: string | null;
  /** The most recent of all sources */
  readonly ageMs: number | null;
  /** Whether that is true for all of them */
  readonly isCityDown: boolean;
  /** Without those that have no rinks */
  readonly sources: readonly SourceStatus[];
}

interface RinksResponse extends ServerStatus {
  readonly rinks: RinksByLanguage | null;
}

/** How fresh the rinks on the page are, all together and for each source */
export interface Freshness {
  /** The most recent of all sources. Null if the page has no rinks. */
  readonly ageMs: number | null;
  /** Whether we know that no city's site can be reached, rather than something else */
  readonly isCityDown: boolean;
  readonly sources: readonly SourceStatus[];
}

export interface LiveRinksListener {
  /** Called with the first rinks, and whenever they change */
  readonly onRinks: (rinks: RinksByLanguage) => void;
  /** Called at least every minute, except while the server hasn't answered yet */
  readonly onFreshness: (freshness: Freshness) => void;
}

// How long the server gets to answer before the page says anything about old rinks
const ANSWER_TIME_MS = 10 * 1000;
const LOAD_TIME_LIMIT_MS = 40 * 1000; // A server that just started first waits for the city's site
const MINUTE_MS = 60 * 1000;

/**
 * Starts getting the rinks. Only stays connected to the server while the page is on screen, since the
 * server refreshes the rinks more often while someone is.
 */
export function followRinks({ onRinks, onFreshness }: LiveRinksListener): void {
  // What the page shows
  let version: string | null = null;
  let refreshedAt: number | null = null; // By this device's clock

  let status: ServerStatus | null = null; // The last one, with ages from when the server sent it
  let statusAt = 0;
  let link: "asking" | "connected" | "lost" = "asking";
  let hasLoaded = false; // Or tried to
  let isLoading = false;
  let missedVersion: string | null = null; // What the server had while the page was loading
  let hasConnected = false;
  let source: EventSource | null = null;
  let answerTimer: ReturnType<typeof setTimeout> | null = null;

  const report = (): void => {
    // While loading, the page's rinks are about to be replaced, so it doesn't matter how old they are
    if (link !== "asking" && hasLoaded && !isLoading && document.visibilityState !== "hidden") {
      const ageMs = refreshedAt === null ? null : Math.max(0, Date.now() - refreshedAt);
      const isConnected = link === "connected";
      const waitedMs = Math.max(0, Date.now() - statusAt);
      onFreshness({
        ageMs,
        isCityDown: isConnected && status?.isCityDown === true,
        sources: (status?.sources ?? []).map((source) => ({
          ...source,
          ageMs: source.ageMs + waitedMs,
          isCityDown: isConnected && source.isCityDown,
        })),
      });
    }
  };

  const stopWaiting = (): void => {
    if (answerTimer) {
      clearTimeout(answerTimer);
      answerTimer = null;
    }
  };

  /** Gives the server some time to answer, since the browser reconnects by itself */
  const waitForAnswer = (): void => {
    answerTimer ??= setTimeout(() => {
      answerTimer = null;
      link = "lost";
      report();
      if (source?.readyState === EventSource.CLOSED) {
        connect(); // The browser gives up if it gets an error page
      }
    }, ANSWER_TIME_MS);
  };

  const handleStatus = (newStatus: ServerStatus): void => {
    link = "connected";
    status = newStatus;
    statusAt = Date.now();
    if (status.version !== null && status.ageMs !== null) {
      if (status.version === version) {
        refreshedAt = Date.now() - status.ageMs;
      } else if (isLoading) {
        missedVersion = status.version;
      } else {
        void load();
      }
    }
    report();
  };

  const load = async (): Promise<void> => {
    isLoading = true;
    missedVersion = null;
    try {
      // @ts-expect-error - window.__VERSION__ is set by server
      const scriptsVersion = String(window.__VERSION__);
      // Without it, Google would give new scripts its old copy of the rinks (see publicFiles.ts)
      const response = await fetch(`/api/rinks?v=${scriptsVersion}`, {
        signal: AbortSignal.timeout(LOAD_TIME_LIMIT_MS),
      });
      if (!response.ok) {
        throw new Error(`Failed to fetch rinks: ${response.status} ${response.statusText}`);
      }
      const { rinks, ...newStatus } = (await response.json()) as RinksResponse;
      if (rinks) {
        version = newStatus.version;
        onRinks(rinks);
      }
      hasLoaded = true;
      isLoading = false;
      handleStatus(newStatus);
      if (missedVersion !== null && missedVersion !== version) {
        void load(); // The rinks may have changed again in the meantime
      }
    } catch (error) {
      console.error("Error loading rinks:", error);
      hasLoaded = true;
      isLoading = false;
      if (link === "asking") {
        link = "lost";
      }
      report();
    }
  };

  const connect = (): void => {
    source?.close();
    // The server's logs tell pages that open from those that are shown again
    source = new EventSource(hasConnected ? "/api/updates" : "/api/updates?first");
    source.onmessage = (event: MessageEvent<string>) => {
      hasConnected = true;
      stopWaiting();
      handleStatus(JSON.parse(event.data) as ServerStatus);
    };
    source.onerror = waitForAnswer;
    waitForAnswer();
  };

  const handleVisibility = (): void => {
    // The rinks can be old when the page is shown again, but only until the server answers
    link = "asking";
    if (document.visibilityState === "hidden") {
      source?.close();
      source = null;
      stopWaiting();
    } else {
      connect();
    }
  };

  const repeat = (): void => {
    report();
    setTimeout(repeat, MINUTE_MS);
  };

  void load();
  if (document.visibilityState !== "hidden") {
    connect();
  }
  document.addEventListener("visibilitychange", handleVisibility);
  setTimeout(repeat, MINUTE_MS);
}
