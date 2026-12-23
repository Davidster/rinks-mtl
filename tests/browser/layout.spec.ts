/**
 * What only a real browser knows: whether everything fits on the screen and can be seen. What the
 * page does is tested in tests/page, which is much faster.
 */

import type { Locator } from "@playwright/test";
import { expect, test, type Site } from "./site.js";

/** Checks that a menu is really visible: on the screen, with nothing covering or clipping it */
async function expectMenuVisible(site: Site, menu: Locator): Promise<void> {
  await site.press(menu.locator("summary"));
  const panel = menu.locator(".chip-menu-panel");
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  const viewport = site.page.viewportSize();
  expect(box && viewport).toBeTruthy();
  if (box && viewport) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    // iPhones once clipped the menus away, which only the pixels show
    const shown = await site.page.screenshot({ clip: box });
    await panel.evaluate((element) => (element.style.opacity = "0"));
    const hidden = await site.page.screenshot({ clip: box });
    await panel.evaluate((element) => (element.style.opacity = ""));
    expect(shown.equals(hidden), "the menu isn't clipped").toBe(false);
  }
  const isOnTop = await panel.evaluate((element) => {
    const label = element.querySelectorAll("label")[1]?.getBoundingClientRect();
    return (
      label !== undefined &&
      element.contains(document.elementFromPoint(label.left + 30, label.top + label.height / 2))
    );
  });
  expect(isOnTop, "nothing covers the menu").toBe(true);
  await site.page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
}

test("warnings about the data can be seen, and don't cover the map", async ({
  site,
  page,
  isMobile,
}) => {
  /** Checks that the map ends where the closed sheet starts, so that Google's logo stays visible */
  const expectMapAboveSheet = async (): Promise<void> => {
    const gap = await page.evaluate(() => {
      const map = document.getElementById("map-container")?.getBoundingClientRect();
      const sheet = document.getElementById("mobile-list-sheet")?.getBoundingClientRect();
      return map && sheet ? sheet.top - map.bottom : NaN;
    });
    expect(Math.abs(gap)).toBeLessThan(1);
  };

  await site.open("/fr", null, { ageMs: 3 * 60 * 60 * 1000, isCityDown: true });
  await expect(site.warning).toBeInViewport({ ratio: 1 });
  await expect(site.warning).toContainText("il y a 3 heures");
  await expect(site.summary).toBeInViewport({ ratio: 1 });
  if (isMobile) {
    await expect(expectMapAboveSheet).toPass();
    await site.press(site.warning);
    await expect(site.rinks.first()).toBeInViewport();
    await expect(site.warning, "stays above the open list").toBeInViewport({ ratio: 1 });
  }

  await site.open("/fr", null, { ageMs: null });
  await expect(site.warning).toBeInViewport({ ratio: 0.99 }); // Its height isn't a whole number
  await expect(site.warning).toContainText("Impossible");
  await expect(site.summary).toBeHidden();
  if (isMobile) {
    await expect(expectMapAboveSheet).toPass();
  }
});

test("everything fits on the screen and can be seen", async ({ site, page, isMobile }) => {
  await site.open("/fr", null);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, "can't scroll sideways").toBe(0);
  await expect(site.search).toBeInViewport();
  await expect(site.summary).toBeInViewport();
  await expectMenuVisible(site, site.chips.locator(".maintenance-menu"));
  await expectMenuVisible(site, site.chips.locator(".type-filter-details"));

  const about = page.locator("#about-sheet");
  await expect(about).toBeHidden();
  await site.press(page.locator("#info-button"));
  await expect(about).toBeInViewport({ ratio: 0.9 });
  await page.keyboard.press("Escape");
  await expect(about).toBeHidden();

  const firstRink = site.rinks.first();
  if (isMobile) {
    await expect(firstRink).not.toBeInViewport();
    await site.press(site.search);
  }
  await site.search.fill("jarry");
  await expect(firstRink).toContainText("Jarry");
  await expect(firstRink).toBeInViewport();
  await expect(site.search, "the results leave the search in reach").toBeInViewport();
});
