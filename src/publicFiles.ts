/**
 * The files that anyone can download from /public/, which are mostly the pages' scripts. Their addresses have
 * a version, like /public/2bb85551/map.js. Google reuses its copy of an address for up to 30 days, even when it
 * opens a newer page, and then left out the parks' pages that its old scripts couldn't read:
 * https://developers.google.com/search/docs/crawling-indexing/javascript/fix-search-javascript
 */

import { createHash } from "crypto";
import { existsSync, readdirSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

/** The only folder whose files anyone can download */
export const PUBLIC_FOLDER = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "public");

const START = "/public/";

/**
 * Gets a version that changes when any of the files does, and only then. They all share it, since they
 * import each other.
 * @param files - What is in them, by name
 */
export function getVersion(files: Readonly<Record<string, string>>): string {
  const sorted = Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1));
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex").slice(0, 8);
}

function readScripts(): Readonly<Record<string, string>> {
  const names = existsSync(PUBLIC_FOLDER) ? readdirSync(PUBLIC_FOLDER) : []; // Not built yet
  return Object.fromEntries(
    names
      .filter((name) => name.endsWith(".js"))
      .map((name) => [name, readFileSync(join(PUBLIC_FOLDER, name), "utf8")])
  );
}

/** From when the server started. While developing, it can be older than the files, which doesn't matter. */
export const PUBLIC_VERSION = getVersion(readScripts());

/**
 * Gets the address of a file, for the pages.
 */
export function getPublicUrl(name: string): string {
  return `${START}${PUBLIC_VERSION}/${name}`;
}

/**
 * Gets which file an address is for, or null if it isn't for one. Any version gets the current file, for the
 * pages that were opened just before an update. The result can contain "..", so check where it leads.
 */
export function getPublicFile(path: string): string | null {
  return path.startsWith(START) ? path.slice(START.length).replace(/^[0-9a-f]{8}\//, "") : null;
}
