/**
 * Loads jsdom, from one file. It normally consists of nearly a thousand, which take seconds to load.
 */

import { existsSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type * as Jsdom from "jsdom";

const require = createRequire(import.meta.url);
const { version } = Object(require("jsdom/package.json"));
const jsdomFolder = dirname(require.resolve("jsdom/package.json"));
const cache = fileURLToPath(new URL("../../node_modules/.cache/", import.meta.url));
const bundle = join(cache, `jsdom-${version}.cjs`);

// Only the first time, or after updating jsdom
if (!existsSync(bundle)) {
  const { buildSync } = await import("esbuild");
  const unfinished = `${bundle}.${process.pid}`; // Test files run at the same time
  buildSync({
    entryPoints: [require.resolve("jsdom")],
    outfile: unfinished,
    bundle: true,
    platform: "node",
    external: ["canvas"],
    logLevel: "error",
    define: {
      // jsdom and css-tree read some of their files from paths that are relative to their code
      __dirname: JSON.stringify(join(jsdomFolder, "lib/jsdom/living/css/helpers")),
      "import.meta.url": JSON.stringify(
        pathToFileURL(require.resolve("css-tree", { paths: [jsdomFolder] })).href
      ),
      // Finds a script for synchronous requests, which the site doesn't make
      "require.resolve": "String",
    },
  });
  try {
    renameSync(unfinished, bundle);
  } catch (error) {
    rmSync(unfinished);
    if (!existsSync(bundle)) {
      throw error; // Otherwise, another test file was first
    }
  }
}

// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
export const { JSDOM } = require(bundle) as typeof Jsdom;
