import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { env } from "../../src/env.js";
import { homePage } from "../../src/pages/home.js";
import { getTranslations, isValidLanguage } from "../../src/pages/translations.js";
import { getClientTranslations } from "../../src/public/translations.js";
import { JSDOM } from "../page/loadJsdom.js";

env.SITE_URL = "https://example.com";
env.GOOGLE_MAPS_FRONTEND_API_KEY = "frontend-key";
env.GOOGLE_MAPS_BACKEND_API_KEY = "backend-key";

const LANGUAGES = ["fr", "en"] as const;

function getIds(html: string): readonly string[] {
  const { document } = new JSDOM(html).window;
  return [...document.querySelectorAll("[id]")].map((element) => element.id);
}

for (const lang of LANGUAGES) {
  test(`the ${lang} page is complete`, () => {
    const html = homePage(lang);
    const { document } = new JSDOM(html).window;
    const getText = (selector: string) => document.querySelector(selector)?.textContent ?? "";
    const getAttribute = (selector: string, name: string) =>
      document.querySelector(selector)?.getAttribute(name);
    const t = getTranslations(lang);
    assert.equal(document.documentElement.lang, lang);
    assert.equal(getText("title"), t.siteTitle);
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

  test(`the ${lang} page doesn't contain the private key`, () => {
    const html = homePage(lang);
    assert.ok(html.includes("key=frontend-key"));
    assert.ok(!html.includes("backend-key"));
  });
}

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
  const pairs = [
    [getTranslations("fr"), getTranslations("en")],
    [getClientTranslations("fr"), getClientTranslations("en")],
  ] as const;
  const getBlanks = (text: string) => text.match(/\{\w+\}/g) ?? [];
  for (const [fr, en] of pairs) {
    const frTexts = new Map<string, string>(Object.entries(fr));
    const enTexts = new Map<string, string>(Object.entries(en));
    assert.deepEqual([...frTexts.keys()].sort(), [...enTexts.keys()].sort());
    for (const [name, text] of frTexts) {
      const enText = enTexts.get(name) ?? "";
      assert.ok(text.trim() && enText.trim(), `${name} isn't empty`);
      assert.deepEqual(getBlanks(text), getBlanks(enText), name);
    }
  }
});

test("only French and English are languages", () => {
  assert.ok(isValidLanguage("fr") && isValidLanguage("en"));
  for (const lang of ["", "FR", "de", "fr-CA", "constructor"]) {
    assert.ok(!isValidLanguage(lang), lang);
  }
});
