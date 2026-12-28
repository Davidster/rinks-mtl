/**
 * Makes the pictures that show with shared links, in src/public. The README also has the English one.
 * They are drawn here, with the site's own logo and rink, so this doesn't load Google Maps.
 * Also makes the icon for phones' home screens, which has to be a PNG.
 * Run it with: npm run share-pictures
 */

import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { HOME_SCREEN_ICON, logoSvg } from "../src/pages/logo.js";
import { parkPictureHtml } from "../src/public/parkPicture.js";

const TEXTS = {
  fr: {
    title: "Voyez quelles patinoires<br>sont ouvertes à Montréal",
    search: "Parc ou rue",
    open: "Ouverte",
    closed: "Fermée",
  },
  en: {
    title: "See which Montreal<br>rinks are open",
    search: "Park or street",
    open: "Open",
    closed: "Closed",
  },
};

const OPEN_DOTS = [
  [42, 72],
  [84, 62],
  [136, 62],
  [108, 98],
  [28, 128],
  [88, 146],
  [136, 122],
] as const;
const CLOSED_DOTS = [
  [66, 116],
  [156, 26],
] as const;

function dotsSvg(dots: readonly (readonly [number, number])[], radius: number): string {
  return dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${radius}" />`).join("");
}

/** A made-up map, since Google's can't be used in other pictures */
const MAP = `<svg class="map" viewBox="0 0 200 190" preserveAspectRatio="xMidYMin slice">
  <path d="M0 0h200v190H0z" fill="#f1f4f5" />
  <path d="M200 60c-30 30-20 70-50 130h50z" fill="#a9d9ee" />
  <path d="M18 92l44-22 22 40-46 24zM112 22l30-14 14 28-30 14z" fill="#c4e8cd" />
  <path d="M-10 66L170-24M-10 118L200 13M-10 172L175 80M30 205L160 140M20-10L112 200M74-10L160 175M-10 40L60 200M128-10L190 110" fill="none" stroke="#cbd5dc" stroke-width="4" />
  <g fill="#13803b" stroke="#fff" stroke-width="2.5">${dotsSvg(OPEN_DOTS, 9)}</g>
  <g fill="#6f7780" stroke="#fff" stroke-width="2.5">${dotsSvg(CLOSED_DOTS, 6.5)}</g>
</svg>`;

const CSS = `
  * { box-sizing: border-box; }
  body { position: relative; height: 315px; margin: 0; overflow: hidden; background: #4f9fd6; color: #22303a; font: 500 15px Outfit; }
  .park-picture { position: absolute; bottom: 0; left: -28px; width: 480px; height: 157px; overflow: visible; }
  .logo { position: absolute; top: 36px; left: 32px; height: 58px; overflow: visible; }
  h1 { position: absolute; top: 100px; left: 34px; margin: 0; color: #fff; font: 700 25px/1.12 Outfit; }
  .phone { position: absolute; top: 26px; right: 34px; width: 212px; height: 330px; overflow: hidden; border: 7px solid #22303a; border-radius: 30px; background: #fff; box-shadow: 0 10px 30px #22303a55; }
  .map { position: absolute; inset: 0 0 auto; width: 100%; height: 190px; }
  .search { position: absolute; top: 10px; right: 9px; left: 9px; height: 31px; padding: 7px 12px; border-radius: 10px; background: #fff; box-shadow: 0 1px 5px #0004; color: #66727a; font-size: 13px; line-height: 17px; }
  .list { position: absolute; top: 172px; right: 0; left: 0; height: 160px; padding: 9px 13px; border-radius: 16px 16px 0 0; background: #fff; }
  .list div { display: flex; align-items: center; justify-content: space-between; height: 42px; border-bottom: 1px solid #e4e9ec; font-weight: 700; }
  .open { color: #13803b; }
  .closed { color: #6f7780; }
`;

test("apple-touch-icon.png", async ({ page }) => {
  await page.setViewportSize({ width: 45, height: 45 }); // 180 pixels, since the config makes it 4 times bigger
  await page.setContent(
    `<style>body { margin: 0; } svg { display: block; }</style>${HOME_SCREEN_ICON}`
  );
  await page.screenshot({
    path: fileURLToPath(new URL("../src/public/apple-touch-icon.png", import.meta.url)),
  });
});

for (const lang of ["fr", "en"] as const) {
  test(`share-${lang}.jpg`, async ({ page }) => {
    const { title, search, open, closed } = TEXTS[lang];
    await page.setContent(`<!DOCTYPE html>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Outfit:wght@500;700&display=block">
      <style>${CSS}</style>
      ${parkPictureHtml(true)}
      ${logoSvg("#fff")}
      <h1>${title}</h1>
      <div class="phone">
        ${MAP}
        <div class="search">${search}</div>
        <div class="list">
          <div>Parc Jarry<span class="open">● ${open}</span></div>
          <div>Parc Howard<span class="closed">● ${closed}</span></div>
        </div>
      </div>`);
    const fontCount = await page.evaluate(async () => {
      const fonts = await Promise.all(
        [500, 700].map((w) => document.fonts.load(`${w} 25px Outfit`))
      );
      return fonts.flat().length;
    });
    expect(fontCount, "the font loaded").toBeGreaterThanOrEqual(2);
    await page.screenshot({
      path: fileURLToPath(new URL(`../src/public/share-${lang}.jpg`, import.meta.url)),
      quality: 85,
    });
  });
}
