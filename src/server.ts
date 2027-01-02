import http from "http";
import { readFileSync, existsSync, statSync } from "fs";
import { join, extname, sep } from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import { gzipSync } from "zlib";
import { botPage } from "./pages/botPage.js";
import { homePage } from "./pages/home.js";
import { getParkPage, sitemapXml, type PageRinks } from "./pages/parkPage.js";
import { getKeysFile, KEYS_PATH } from "./parsers/botSignature.js";
import { getCandiacRinks } from "./parsers/candiacRinks.js";
import { getCarignanRinks } from "./parsers/carignanRinks.js";
import { getCoteSaintLucRinks } from "./parsers/coteSaintLucRinks.js";
import { getDorvalRinks } from "./parsers/dorvalRinks.js";
import { getPointeClaireRinks } from "./parsers/pointeClaireRinks.js";
import { getParkInPath } from "./public/parkLinks.js";
import { getClientTranslations } from "./public/translations.js";
import { env } from "./env.js";
import { getPublicFile, PUBLIC_FOLDER } from "./publicFiles.js";
import { combineRinkStores } from "./services/allRinks.js";
import { createIceConditions, type IceConditions } from "./services/iceConditions.js";
import { getRinksWithPositions } from "./services/parkPositions.js";
import { createRinkStore, type RinkStore } from "./services/rinkStore.js";
import type { Rink } from "./types/rink.js";
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const STATUS_REPEAT_MS = 30 * 1000;

const iceConditions: IceConditions = createIceConditions(() =>
  montreal.update((rinks) => iceConditions.addKnown(rinks))
);
const montreal: RinkStore = createRinkStore(async () =>
  iceConditions.addAll(await getRinksWithPositions())
);

/** The rinks of every source */
const rinkStore = combineRinkStores({ source: "montreal", name: "Montréal", store: montreal }, [
  {
    source: "pointe-claire",
    name: "Pointe-Claire",
    store: createRinkStore(getPointeClaireRinks),
  },
  {
    source: "cote-saint-luc",
    name: "Côte-Saint-Luc",
    store: createRinkStore(getCoteSaintLucRinks),
  },
  { source: "dorval", name: "Dorval", store: createRinkStore(getDorvalRinks) },
  { source: "candiac", name: "Candiac", store: createRinkStore(getCandiacRinks) },
  { source: "carignan", name: "Carignan", store: createRinkStore(getCarignanRinks) },
]);

let openPageCount = 0; // Connected to /api/updates

/**
 * Extracts the client IP address from the request.
 * Checks X-Forwarded-For header first (for proxied requests), then falls back to remoteAddress.
 */
function getClientIp(req: http.IncomingMessage): string {
  // Check X-Forwarded-For header (Railway and other proxies set this)
  const forwardedFor = req.headers["x-forwarded-for"];
  if (forwardedFor) {
    // X-Forwarded-For can contain multiple IPs (client, proxy1, proxy2, ...)
    // The first one is the original client IP
    const ips = typeof forwardedFor === "string" ? forwardedFor.split(",") : forwardedFor;
    const firstIp = ips[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }

  // Check X-Real-IP header (alternative header some proxies use)
  const realIp = req.headers["x-real-ip"];
  if (realIp) {
    const ip = typeof realIp === "string" ? realIp.trim() : realIp[0]?.trim();
    if (ip) {
      return ip;
    }
  }

  // Fall back to socket remote address
  return req.socket.remoteAddress ?? "unknown";
}

/**
 * Sends a file or page, compressed if the browser supports it.
 */
function sendCompressed(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  body: string | Uint8Array,
  headers: http.OutgoingHttpHeaders,
  status = 200
): void {
  const isSupported = /\bgzip\b/.test(String(req.headers["accept-encoding"]));
  res
    .writeHead(status, {
      ...headers,
      Vary: "Accept-Encoding",
      ...(isSupported ? { "Content-Encoding": "gzip" } : {}),
    })
    .end(isSupported ? gzipSync(body) : body);
}

/**
 * Gets the rinks like pages get them from /api/rinks, with dates as text. Null if there are none yet.
 */
function getPageRinks(): PageRinks | null {
  const rinks = rinkStore.getRinks();
  const toPageRinks = (someRinks: readonly Rink[]): PageRinks["fr"] =>
    someRinks.map((rink) => ({ ...rink, lastUpdated: rink.lastUpdated?.toISOString() ?? null }));
  return rinks && { fr: toPageRinks(rinks.fr), en: toPageRinks(rinks.en) };
}

/** The website. Not listening yet: index.ts starts it, and tests start their own. */
export const server = http.createServer((req, res) => {
  // Not parsed as a URL, since that throws for some nonsense that bots send
  const requestPath = req.url ?? "";
  const pathname = requestPath.split("?", 1)[0] ?? "";
  const query = requestPath.slice(pathname.length); // With its "?", or empty
  const clientIp = getClientIp(req);
  const userAgent = req.headers["user-agent"] ?? "unknown";

  const handleRequest = async () => {
    // API endpoint for rinks data
    if (pathname === "/api/rinks") {
      await rinkStore.start(); // Only waits if the server has just started
      console.info(`[API] [v2] /api/rinks - IP: ${clientIp} - User-Agent: ${userAgent}`);
      const responseBody = JSON.stringify({
        rinks: rinkStore.getRinks(),
        ...rinkStore.getStatus(),
      });
      sendCompressed(req, res, responseBody, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      return;
    }

    // Tells open pages about every refresh, over a connection that stays open (server-sent events)
    if (pathname === "/api/updates") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      const sendStatus = (): void => {
        // Browsers send the id back when they reconnect by themselves
        res.write(`id: 1\ndata: ${JSON.stringify(rinkStore.getStatus())}\n\n`);
      };
      const unsubscribe = rinkStore.subscribe(sendStatus);
      sendStatus();
      // Proxies close connections that look unused
      const repeat = setInterval(sendStatus, STATUS_REPEAT_MS);

      // To see how many people use the site, and for how long. Pages leave when they are hidden.
      // "Opened" is a page's first connection, to compare with the visits that GoatCounter counts.
      const isFirst = query === "?first" && req.headers["last-event-id"] === undefined;
      const connectedAt = Date.now();
      const logPage = (event: string): void =>
        console.info(
          `[LIVE] ${event} - Open pages: ${openPageCount} - IP: ${clientIp} - User-Agent: ${userAgent}`
        );
      openPageCount++;
      logPage(isFirst ? "Opened" : "Connected");
      res.on("close", () => {
        clearInterval(repeat);
        unsubscribe();
        openPageCount--;
        logPage(`Left after ${Math.round((Date.now() - connectedAt) / 1000)} s`);
      });
      return;
    }

    // For Railway's health check, if it is on in the service's settings: visitors only get a new
    // version once this returns 200, so it waits for the conditions of the ice too. It also makes the
    // new version load the rinks. Nothing asks for this while developing.
    if (pathname === "/health") {
      void rinkStore.start();
      const isReady = rinkStore.isReady() && iceConditions.isReady();
      res.writeHead(isReady ? 200 : 503).end(isReady ? "Ready" : "Not ready yet");
      return;
    }

    if (pathname === "/version") {
      res
        .writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" })
        .end(JSON.stringify({ commit: env.COMMIT }));
      return;
    }

    // For the cities whose sites we read: our user agent links to it
    if (pathname === "/bot") {
      sendCompressed(req, res, botPage(), { "Content-Type": "text/html" });
      return;
    }

    // Our bot's public key, for Cloudflare
    if (pathname === KEYS_PATH) {
      const file = getKeysFile();
      if (file) {
        res.writeHead(200, file.headers).end(file.body);
      } else {
        res.writeHead(404).end("Not Found");
      }
      return;
    }

    // Favicon
    if (pathname === "/favicon.svg" || pathname === "/favicon.ico") {
      try {
        // Try dist first (production), then src (dev mode)
        const distPath = join(__dirname, "..", "dist", "public", "favicon.svg");
        const srcPath = join(__dirname, "..", "src", "public", "favicon.svg");
        const filePath = existsSync(distPath) ? distPath : srcPath;

        if (!existsSync(filePath)) {
          res.writeHead(404).end("Not Found");
          return;
        }
        const fileContent = readFileSync(filePath);
        res.writeHead(200, { "Content-Type": "image/svg+xml" }).end(fileContent);
        return;
      } catch (error) {
        console.error("Error serving favicon:", error);
        res.writeHead(500).end("Internal Server Error");
        return;
      }
    }

    // The pictures that apps show with links to the site
    if (pathname === "/share-fr.jpg" || pathname === "/share-en.jpg") {
      const picture = readFileSync(join(__dirname, "..", "src", "public", pathname));
      res.writeHead(200, { "Content-Type": "image/jpeg" }).end(picture);
      return;
    }

    // The icon for phones' home screens
    if (pathname === "/apple-touch-icon.png") {
      const icon = readFileSync(join(__dirname, "..", "src", "public", pathname));
      res.writeHead(200, { "Content-Type": "image/png" }).end(icon);
      return;
    }

    // GoatCounter's script (see public/visits.ts)
    if (pathname === "/count.js") {
      const script = readFileSync(join(__dirname, "..", "src", "public", "count.js"));
      sendCompressed(req, res, script, {
        "Content-Type": "application/javascript",
        "Cache-Control": "public, max-age=86400",
      });
      return;
    }

    // SEO: robots.txt
    if (pathname === "/robots.txt") {
      const robotsTxt = `User-agent: *
Allow: /
Sitemap: ${env.SITE_URL}/sitemap.xml
`;
      res.writeHead(200, { "Content-Type": "text/plain" }).end(robotsTxt);
      return;
    }

    // SEO: sitemap.xml
    if (pathname === "/sitemap.xml") {
      const sitemap = sitemapXml(env.SITE_URL, getPageRinks());
      res.writeHead(200, { "Content-Type": "application/xml" }).end(sitemap);
      return;
    }

    // Static file serving for /public/ paths
    const publicFile = getPublicFile(pathname);
    if (publicFile !== null) {
      try {
        // The path can contain "..", so make sure that it doesn't lead out of the public folder
        const filePath = join(PUBLIC_FOLDER, publicFile);
        if (
          !filePath.startsWith(PUBLIC_FOLDER + sep) ||
          !statSync(filePath, { throwIfNoEntry: false })?.isFile()
        ) {
          res.writeHead(404).end("Not Found");
          return;
        }

        const fileContent = readFileSync(filePath);
        const ext = extname(filePath);
        const mimeTypes: Record<string, string> = {
          ".js": "application/javascript",
          ".css": "text/css",
          ".json": "application/json",
          ".png": "image/png",
          ".jpg": "image/jpeg",
          ".gif": "image/gif",
          ".svg": "image/svg+xml",
        };
        const contentType = mimeTypes[ext] || "application/octet-stream";

        sendCompressed(req, res, fileContent, { "Content-Type": contentType });
        return;
      } catch (error) {
        console.error("Error serving static file:", error);
        res.writeHead(500).end("Internal Server Error");
        return;
      }
    }

    // Redirect root to default language (French), preserving query params
    if (pathname === "" || pathname === "/") {
      res.writeHead(302, { Location: `/fr${query}` }).end();
      return;
    }

    // The home page in each language, and the parks' pages
    const lang = pathname.startsWith("/en") ? "en" : "fr";
    const parkAddress = getParkInPath(pathname, getClientTranslations(lang));
    if (pathname === `/${lang}` || parkAddress) {
      try {
        const rinks = getPageRinks();
        const park = rinks && parkAddress && getParkPage(rinks, lang, parkAddress, query);
        const parkPath = park?.paths[lang];
        if (parkPath && parkPath !== pathname) {
          res.writeHead(301, { Location: parkPath + query }).end(); // An old address, or one of its other names
          return;
        }
        console.info(`[VISIT] [v2] ${pathname} - IP: ${clientIp} - User-Agent: ${userAgent}`);
        const headers = { "Content-Type": "text/html" };
        if (parkAddress && !park) {
          // Shows the map with its list. If some rinks just haven't loaded yet, the page opens the
          // park once they have, and search engines come back later.
          const status = rinkStore.hasAll() ? 404 : 503;
          sendCompressed(
            req,
            res,
            homePage(lang, { rinks: rinks?.[lang], query }),
            headers,
            status
          );
          return;
        }
        sendCompressed(req, res, homePage(lang, { rinks: rinks?.[lang], query, park }), headers);
        return;
      } catch (error) {
        console.error(`[VISIT] ${pathname} - Error - IP: ${clientIp}`, error);
        res.writeHead(500).end("Internal Server Error");
        return;
      }
    }

    // Unknown route
    console.error(`Unexpected path: ${pathname}`);
    res.writeHead(404).end("Not Found");
  };

  void handleRequest();
});
