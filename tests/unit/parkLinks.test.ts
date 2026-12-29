import assert from "node:assert/strict";
import { test } from "node:test";
import savedRinks from "../data/rinks.json" with { type: "json" };
import { findPark, getParkInPath, getParkPath } from "../../src/public/parkLinks.js";
import type { Rink } from "../../src/public/rinkFilters.js";
import { getClientTranslations } from "../../src/public/translations.js";

const FR = getClientTranslations("fr");
const EN = getClientTranslations("en");

const [HOUDE] = savedRinks.en.filter(({ name }) => name === "Parc Houde");
assert.ok(HOUDE);

/** A park with the same name as one in Montreal */
const OTHER_HOUDE: Rink = {
  ...HOUDE,
  hyperlink: "https://example.com/parc-houde",
  city: "Saint-Lambert",
  source: "saint-lambert",
  lat: 45.5,
  lng: -73.5,
};

function findCity(rinks: readonly Rink[], path: string): string | undefined {
  const address = getParkInPath(path, EN);
  assert.ok(address);
  return findPark(rinks, address)?.rinks[0]?.city;
}

test("a park's address has its city, without accents or capitals", () => {
  assert.equal(getParkPath([HOUDE], FR), "/fr/patinoires/montreal/parc-houde");
  assert.equal(getParkPath([HOUDE], EN), "/en/rinks/montreal/parc-houde");
  for (const [city, expected] of [
    ["Côte-Saint-Luc", "cote-saint-luc"],
    ["L’Île-Perrot", "l-ile-perrot"],
    ["Deux Montagnes", "deux-montagnes"],
  ] as const) {
    assert.equal(getParkPath([{ ...HOUDE, city }], EN), `/en/rinks/${expected}/parc-houde`);
  }
});

test("reads addresses, where those without a city are from when Montreal was the only one", () => {
  const park = { city: "montreal", name: "parc-houde" };
  assert.deepEqual(getParkInPath("/en/rinks/montreal/parc-houde", EN), park);
  assert.deepEqual(getParkInPath("/en/rinks/montreal/parc-houde/", EN), park);
  assert.deepEqual(getParkInPath("/en/rinks/parc-houde", EN), park);
  assert.deepEqual(getParkInPath("/en/rinks/parc-houde/", EN), park);
  assert.deepEqual(getParkInPath("/fr/patinoires/laval/parc-houde", FR), {
    ...park,
    city: "laval",
  });
  for (const path of ["/en", "/en/rinks", "/en/rinks/", "/en/rinks//", "/en/rinks/a/b/c"]) {
    assert.equal(getParkInPath(path, EN), null, path);
  }
  assert.equal(getParkInPath("/en/rinks//parc-houde", EN), null);
  assert.equal(getParkInPath("/en/rinks/parc-houde", FR), null, "The other language");
});

test("parks with the same name in two cities don't get mixed up", () => {
  for (const rinks of [
    [HOUDE, OTHER_HOUDE],
    [OTHER_HOUDE, HOUDE],
  ]) {
    assert.equal(findCity(rinks, "/en/rinks/montreal/parc-houde"), "Montréal");
    assert.equal(findCity(rinks, "/en/rinks/saint-lambert/parc-houde"), "Saint-Lambert");
    assert.equal(findCity(rinks, "/en/rinks/parc-houde"), "Montréal", "An old address");
  }
  assert.equal(findCity([OTHER_HOUDE], "/en/rinks/parc-houde"), undefined);
  assert.equal(findCity([HOUDE], "/en/rinks/laval/parc-houde"), undefined);
});
