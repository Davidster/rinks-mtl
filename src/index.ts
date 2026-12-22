import "dotenv/config";
import http from "http";
import url from "url";
import { readFileSync, existsSync, statSync } from "fs";
import { join, extname, sep } from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
// import open from "open"; // Commented out - uncomment if needed for auto-opening browser
import { homePage } from "./pages/home.js";
import { env } from "./env.js";
import { getGeocodedRinks } from "./services/rinkGeocoding.js";
import { isValidLanguage } from "./pages/translations.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** The only folder whose files anyone can download */
const PUBLIC_FOLDER = join(__dirname, "..", "dist", "public");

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

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url ?? "", true);
  const pathname = parsedUrl.pathname;
  const clientIp = getClientIp(req);
  const userAgent = req.headers["user-agent"] ?? "unknown";

  const handleRequest = async () => {
    // API endpoint for rinks data
    if (pathname === "/api/rinks") {
      try {
        const geocodedRinks = await getGeocodedRinks();
        console.info(`[API] [v2] /api/rinks - IP: ${clientIp} - User-Agent: ${userAgent}`);
        const responseData = {
          rinks: {
            // TypeScript incorrectly flags these as unsafe, but they're correctly typed
            en: geocodedRinks.rinksEn,
            fr: geocodedRinks.rinksFr,
          },
        };
        const responseBody = JSON.stringify(responseData);
        res.writeHead(200, { "Content-Type": "application/json" }).end(responseBody);
        return;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.error(`[API] /api/rinks - Error - IP: ${clientIp}`, errorMessage);
        res.writeHead(500).end(JSON.stringify({ error: "Internal Server Error" }));
        return;
      }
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
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url>
    <loc>${env.SITE_URL}/fr</loc>
    <lastmod>${new Date().toISOString().split("T")[0]}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
    <xhtml:link rel="alternate" hreflang="fr" href="${env.SITE_URL}/fr"/>
    <xhtml:link rel="alternate" hreflang="en" href="${env.SITE_URL}/en"/>
  </url>
  <url>
    <loc>${env.SITE_URL}/en</loc>
    <lastmod>${new Date().toISOString().split("T")[0]}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
    <xhtml:link rel="alternate" hreflang="en" href="${env.SITE_URL}/en"/>
    <xhtml:link rel="alternate" hreflang="fr" href="${env.SITE_URL}/fr"/>
  </url>
</urlset>
`;
      res.writeHead(200, { "Content-Type": "application/xml" }).end(sitemap);
      return;
    }

    // Static file serving for /public/ paths
    if (pathname?.startsWith("/public/")) {
      try {
        // The path can contain "..", so make sure that it doesn't lead out of the public folder
        const filePath = join(PUBLIC_FOLDER, pathname.slice("/public/".length));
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

        res.writeHead(200, { "Content-Type": contentType }).end(fileContent);
        return;
      } catch (error) {
        console.error("Error serving static file:", error);
        res.writeHead(500).end("Internal Server Error");
        return;
      }
    }

    // Redirect root to default language (French), preserving query params
    if (pathname === "" || pathname === "/") {
      let queryString = "";
      if (parsedUrl.query && typeof parsedUrl.query === "object") {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(parsedUrl.query)) {
          if (typeof value === "string") {
            params.set(key, value);
          } else if (Array.isArray(value)) {
            params.set(key, value[0] ?? "");
          }
        }
        const queryStr = params.toString();
        queryString = queryStr ? `?${queryStr}` : "";
      }
      res.writeHead(302, { Location: `/fr${queryString}` }).end();
      return;
    }

    // Language-specific home pages
    if (pathname === "/fr" || pathname === "/en") {
      try {
        const lang = pathname.slice(1); // Remove leading slash
        if (!isValidLanguage(lang)) {
          res.writeHead(404).end("Not Found");
          return;
        }
        const html = homePage(lang);
        console.info(`[VISIT] [v2] /${lang} - IP: ${clientIp} - User-Agent: ${userAgent}`);
        res.writeHead(200, { "Content-Type": "text/html" }).end(html);
        return;
      } catch (error) {
        console.error(`[VISIT] /${pathname} - Error - IP: ${clientIp}`, error);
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

server.listen(env.PORT, () => {
  console.info(`Server running at port ${env.PORT}`);
  // Open browser automatically in dev mode
  if (process.env.NODE_ENV !== "production") {
    // const browserUrl = `http://localhost:${env.PORT}`;
    // void open(browserUrl); // Uncomment to enable auto-opening browser
  }
});
