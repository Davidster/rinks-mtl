import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as cheerio from "cheerio";
import { env } from "../../src/env.js";
import { homePage } from "../../src/pages/home.js";
import { getTranslations, isValidLanguage } from "../../src/pages/translations.js";
import { getClientTranslations } from "../../src/public/translations.js";

env.SITE_URL = "https://example.com";
env.GOOGLE_MAPS_FRONTEND_API_KEY = "frontend-key";
env.GOOGLE_MAPS_BACKEND_API_KEY = "backend-key";

const LANGUAGES = ["fr", "en"] as const;

function getIds(html: string): readonly string[] {
  const $ = cheerio.load(html);
  return $("[id]")
    .toArray()
    .map((element) => $(element).attr("id") ?? "");
}

for (const lang of LANGUAGES) {
  test(`the ${lang} page is complete`, () => {
    const html = homePage(lang);
    const $ = cheerio.load(html);
    const t = getTranslations(lang);
    assert.equal($("html").attr("lang"), lang);
    assert.equal($("title").text(), t.siteTitle);
    assert.equal($("h1").text(), t.welcomeTitle);
    assert.equal($('link[rel="canonical"]').attr("href"), `https://example.com/${lang}`);
    for (const other of LANGUAGES) {
      const link = $(`link[rel="alternate"][hreflang="${other}"]`);
      assert.equal(link.attr("href"), `https://example.com/${other}`);
    }
    assert.equal($('.language-link[aria-current="page"]').attr("data-lang"), lang);
    assert.doesNotThrow(() => void JSON.parse($('script[type="application/ld+json"]').text()));
    assert.doesNotThrow(() => void JSON.parse($('script[type="importmap"]').text()));

    assert.doesNotMatch(html, /undefined|\[object |\bNaN\b|\$\{/);
    $("script, style").remove();
    assert.doesNotMatch($("body").text(), /[{}]/, "No blanks left to fill in");
  });

  test(`the ${lang} page's buttons and fields all have a name for screen readers`, () => {
    const $ = cheerio.load(homePage(lang));
    $("button, input[type='text']").each((_index, element) => {
      const name = $(element).attr("aria-label") ?? $(element).text().trim();
      assert.ok(name, $.html(element));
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
