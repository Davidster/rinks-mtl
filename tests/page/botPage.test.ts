import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { buildSync } from "esbuild";
import { botPage } from "../../src/pages/botPage.js";
import { JSDOM } from "./loadJsdom.js";

const PUBLIC_FOLDER = new URL("../../src/public/", import.meta.url);

test("the page about the bot is counted once, without its query", () => {
  const dom = new JSDOM(botPage(true), {
    url: "https://patinou.ca/bot?secret",
    runScripts: "outside-only",
    pretendToBeVisual: true, // On screen
  });
  const beacons: string[] = [];
  Object.defineProperty(dom.window.navigator, "sendBeacon", {
    value: (url: string) => beacons.push(url) > 0,
  });
  const [output] = buildSync({
    entryPoints: [fileURLToPath(new URL("botPage.ts", PUBLIC_FOLDER))],
    bundle: true,
    format: "iife",
    write: false,
  }).outputFiles;
  assert.ok(output);
  const context = dom.getInternalVMContext();
  new Script(output.text).runInContext(context);
  new Script(readFileSync(new URL("count.js", PUBLIC_FOLDER), "utf8")).runInContext(context);
  const element = dom.window.document.querySelector("script[data-goatcounter]");
  element?.dispatchEvent(new dom.window.Event("load"));

  assert.equal(beacons.length, 1);
  assert.equal(new URL(beacons[0] ?? "").searchParams.get("p"), "/bot");
  assert.doesNotMatch(beacons[0] ?? "", /secret/);
});
