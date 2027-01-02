import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { env } from "../../src/env.js";
import { homePage } from "../../src/pages/home.js";
import { getParkPage } from "../../src/pages/parkPage.js";
import { getTranslations, isValidLanguage } from "../../src/pages/translations.js";
import { getParkPath } from "../../src/public/parkLinks.js";
import { getClientTranslations } from "../../src/public/translations.js";
import { JSDOM } from "../page/loadJsdom.js";

env.SITE_URL = "https://example.com";
env.GOOGLE_MAPS_FRONTEND_API_KEY = "frontend-key";

const LANGUAGES = ["fr", "en"] as const;

function getIds(html: string): readonly string[] {
  const { document } = new JSDOM(html).window;
  return [...document.querySelectorAll("[id]")].map((element) => element.id);
}

test("the text doesn't change once Google Maps adds its own fonts", () => {
  const fonts = homePage("fr").match(/font-family:[^;]+/g) ?? [];
  assert.ok(fonts.length > 0);
  for (const font of fonts) {
    assert.doesNotMatch(font, /Roboto|Google Sans/);
  }
});

test("every color has a name, and a dark version", () => {
  const css = homePage("fr").match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
  const getColors = (selector: string): ReadonlyMap<string, string> => {
    const [, block = ""] = css.split(`\n    ${selector} {\n`);
    const declarations = block.slice(0, block.indexOf("\n    }")).matchAll(/--([\w-]+): ([^;]+);/g);
    return new Map([...declarations].map(([, name = "", color = ""]) => [name, color]));
  };
  const light = getColors(":root");
  const dark = getColors(".dark");
  assert.ok(light.size > 30);
  for (const name of light.keys()) {
    assert.ok(dark.has(name), `--${name} has a dark version`);
  }
  for (const [, name = ""] of css.matchAll(/var\(--([\w-]+)\)/g)) {
    assert.ok(
      light.has(name) || css.includes(`  --${name}: `) || name === "details-low-height",
      `--${name} exists`
    );
  }
  // Colors written directly would be the same in dark mode, where they may be unreadable
  const rules = css.slice(css.indexOf(".no-location"));
  assert.deepEqual(rules.match(/[\w-]+: [^;{}]*(?:#[0-9a-f]{3,6}\b|\bwhite\b)[^;{}]*;/g), [
    ...["background-color: #e74c3c;", "color: white;"], // Errors
    ...["color: #4285f4;", "color: #b9d1fb;"], // While locating the visitor
    "color: white;", // The message over the map
  ]);
});

for (const lang of LANGUAGES) {
  test(`the ${lang} page is complete`, () => {
    const html = homePage(lang);
    const { document } = new JSDOM(html).window;
    const getText = (selector: string) => document.querySelector(selector)?.textContent ?? "";
    const getAttribute = (selector: string, name: string) =>
      document.querySelector(selector)?.getAttribute(name);
    const t = getTranslations(lang);
    assert.equal(document.documentElement.lang, lang);
    assert.equal(getText("title"), getClientTranslations(lang).siteTitle);
    assert.equal(getText("h1"), t.welcomeTitle);
    assert.equal(getAttribute('link[rel="canonical"]', "href"), `https://example.com/${lang}`);
    for (const other of LANGUAGES) {
      const link = `link[rel="alternate"][hreflang="${other}"]`;
      assert.equal(getAttribute(link, "href"), `https://example.com/${other}`);
    }
    const image = `https://example.com/share-${lang}.jpg`;
    assert.equal(getAttribute('meta[property="og:image"]', "content"), image);
    assert.equal(getAttribute('meta[property="twitter:image"]', "content"), image);
    assert.equal(getAttribute('.language-link[aria-current="page"]', "data-lang"), lang);
    assert.doesNotThrow(() => void JSON.parse(getText('script[type="application/ld+json"]')));
    assert.doesNotThrow(() => void JSON.parse(getText('script[type="importmap"]')));

    assert.doesNotMatch(html, /undefined|\[object |\bNaN\b|\$\{/);
    document.querySelectorAll("script, style").forEach((element) => element.remove());
    assert.doesNotMatch(getText("body"), /[{}]/, "No blanks left to fill in");
  });

  test(`the ${lang} page's buttons and fields all have a name for screen readers`, () => {
    const { document } = new JSDOM(homePage(lang)).window;
    document.querySelectorAll("button, input[type='text']").forEach((element) => {
      const name = element.getAttribute("aria-label") ?? element.textContent.trim();
      assert.ok(name, element.outerHTML);
    });
  });

  test(`the ${lang} page gives Google the map's key`, () => {
    assert.ok(homePage(lang).includes("key=frontend-key"));
  });
}

test("the city's data can't add HTML to a park's page", () => {
  const attack = `</script><img src=x onerror="alert('hi')"> & {types}`;
  const rink = {
    ...{ type: attack, iceStatus: attack, lastUpdatedRaw: attack, lastUpdated: null },
    ...{ isOpen: true, name: attack, address: attack, lat: 45.5, lng: -73.6 },
    hyperlink: `https://montreal.ca/lieux/"><img>`,
    ...{ city: attack, source: attack },
  };
  const path = getParkPath([rink], getClientTranslations("fr"));
  assert.match(path, /^[\w/%-]+$/, "Nothing that HTML would need to escape");
  const city = path.split("/").at(-2) ?? "";
  const park = getParkPage({ fr: [rink], en: [rink] }, "fr", { city, name: '"><img>' }, "");
  assert.ok(park);
  for (const html of [homePage("fr", { park }), homePage("fr", { rinks: [rink] })]) {
    const { document } = new JSDOM(html).window;
    assert.equal(document.querySelector("img"), null);
    const data = document.querySelector('script[type="application/ld+json"]')?.textContent ?? "";
    assert.doesNotThrow(() => void JSON.parse(data));
  }
  const { document } = new JSDOM(homePage("fr", { park })).window;
  const getContent = (name: string) =>
    document.querySelector(`meta[name="${name}"]`)?.getAttribute("content") ?? "";
  assert.ok(document.title.startsWith(`${attack} : `));
  assert.ok(getContent("description").startsWith(`${attack}, ${attack}, ${attack}. `));
  assert.equal(document.querySelector(".park-name")?.textContent, attack);
});

test("both pages have the same elements, each once", () => {
  const ids = getIds(homePage("fr"));
  assert.equal(new Set(ids).size, ids.length, "No id is used twice");
  assert.deepEqual(getIds(homePage("en")), ids);
});

test("every element that the scripts look up by id is on the page", () => {
  const ids = new Set(getIds(homePage("fr")));
  const folder = new URL("../../src/public/", import.meta.url);
  let count = 0;
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".ts"))) {
    const code = readFileSync(new URL(file, folder), "utf8");
    for (const [, id = ""] of code.matchAll(/getElementById\(\s*"([^"]+)"/g)) {
      count++;
      assert.ok(ids.has(id), `${file} uses #${id}`);
    }
  }
  assert.ok(count > 20, "Found the lookups");
});

test("every text exists in both languages, with the same blanks to fill in", () => {
  const { maintenanceOptions: frOptions, ...frClient } = getClientTranslations("fr");
  const { maintenanceOptions: enOptions, ...enClient } = getClientTranslations("en");
  const pairs = [
    [getTranslations("fr"), getTranslations("en")],
    [frClient, enClient],
    [frOptions, enOptions],
  ] as const;
  const getBlanks = (text: string) => text.match(/\{\w+\}/g) ?? [];
  for (const [fr, en] of pairs) {
    const frTexts = new Map<string, string>(Object.entries(fr));
    const enTexts = new Map<string, string>(Object.entries(en));
    assert.deepEqual([...frTexts.keys()].sort(), [...enTexts.keys()].sort());
    for (const [name, text] of frTexts) {
      const enText = enTexts.get(name) ?? "";
      assert.ok(text.trim() && enText.trim(), `${name} isn't empty`);
      // In French, the words before a park's name depend on it: "du parc", "de la place"
      const expected = name === "nearbyRinks" ? [] : getBlanks(enText);
      assert.deepEqual(getBlanks(text), expected, name);
    }
  }
});

test("only French and English are languages", () => {
  assert.ok(isValidLanguage("fr") && isValidLanguage("en"));
  for (const lang of ["", "FR", "de", "fr-CA", "constructor"]) {
    assert.ok(!isValidLanguage(lang), lang);
  }
});
