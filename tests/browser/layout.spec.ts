/**
 * What only a real browser knows: whether everything fits on the screen and can be seen. What the
 * page does is tested in tests/page, which is much faster.
 */

import type { Locator, Page } from "@playwright/test";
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

for (const path of ["/fr", "/en"]) {
  test(`a park's details fit on the screen, in ${path}`, async ({ site, page, isMobile }) => {
    await site.open(path, null);
    const getTop = (): Promise<number> =>
      page.locator("#details").evaluate((element) => element.getBoundingClientRect().top);
    if (isMobile) {
      await site.press(page.locator("#mobile-list-header"));
    }
    await site.press(site.rinks.first());
    const updated = page.locator(".park-updated");
    const picture = page.locator(".park-picture");
    await expect(picture).toBeInViewport({ ratio: 1 });
    const spaceAboveCross = await picture.evaluate((svg) => {
      const cross = svg.querySelector(".cross")?.getBoundingClientRect();
      return (cross?.top ?? NaN) - svg.getBoundingClientRect().top;
    });
    expect(spaceAboveCross, "the picture isn't cut off").toBeGreaterThan(15);
    expect((await picture.boundingBox())?.height, "stays thin").toBeLessThan(125);
    await expect(page.locator(".park-links a").last()).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".ice-condition").first()).toBeInViewport({ ratio: 1 });
    await expect(updated).toBeInViewport({ ratio: 1 });
    await expect(site.rinks.first()).not.toBeInViewport();

    if (isMobile) {
      const height = page.viewportSize()?.height ?? NaN;
      expect(await getTop(), "leaves room for the map").toBeGreaterThan(height * 0.3);
      await page.setViewportSize({ width: 320, height });

      // Pulled down, only the park's name and address show, and the map ends above them
      const { x, y } = (await page.locator("#details-grip").boundingBox()) ?? { x: NaN, y: NaN };
      await page.mouse.move(x + 100, y + 5);
      await page.mouse.down();
      await page.mouse.move(x + 100, y + 100, { steps: 5 });
      await page.mouse.move(x + 100, height - 20, { steps: 5 });
      await page.mouse.up();
      await expect(picture, "folds away").toHaveCSS("opacity", "0");
      await expect(async () => {
        // Not 1, since heights aren't whole numbers and the button's tap area is cut off a bit
        await expect(page.locator(".park-address")).toBeInViewport({ ratio: 0.9, timeout: 500 });
        await expect(page.locator(".all-rinks")).toBeInViewport({ ratio: 0.9, timeout: 500 });
        await expect(page.locator(".park-links a").first()).not.toBeInViewport({ timeout: 500 });
        const gap = await page.evaluate(() => {
          const button = document.querySelector(".all-rinks")?.getBoundingClientRect();
          const text = document.createRange();
          text.selectNodeContents(document.querySelector(".park-name") ?? document.body);
          const name = text.getBoundingClientRect();
          return button && button.top < name.bottom ? button.left - name.right : NaN;
        });
        expect(gap, "the button is next to the name").toBeGreaterThanOrEqual(0);
        const map = await page.locator("#map-container").boundingBox();
        expect((map?.y ?? NaN) + (map?.height ?? NaN)).toBeLessThanOrEqual((await getTop()) + 1);
      }).toPass({ timeout: 5_000 });
      await site.press(page.locator("#details-grip"));
      await expect(picture).toHaveCSS("opacity", "1");
    }
    const overflow = await page
      .locator("#details-content")
      .evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow, "can't scroll sideways").toBe(0);

    if (isMobile) {
      await site.press(page.locator("#details-grip"));
      await expect(async () => expect(await getTop()).toBeCloseTo(154, 0)).toPass();
    }
    await page.locator(".nearby .rink").last().scrollIntoViewIfNeeded();
    // Not 1, since heights aren't whole numbers
    await expect(page.locator(".nearby .rink").last()).toBeInViewport({ ratio: 0.99 });
    await page.locator(".all-rinks").scrollIntoViewIfNeeded();
    await site.press(page.locator(".all-rinks"));
    await expect(site.rinks.first()).toBeInViewport();
    await expect(page.locator(".park-name")).not.toBeInViewport();
  });
}

test.describe("with animations", () => {
  // Other things that scroll or get the focus can stop the chips from sliding, like in Safari
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("the chips that are on are first on phones, in their usual order, and can be seen", async ({
    site,
    page,
    isMobile,
  }) => {
    const multiple = site.chips.locator("label").filter({ hasText: "2+ patinoires" });
    const open = site.chips.locator("label").filter({ hasText: "Ouvertes" });
    /** Turns "Near me" on or off without asking for a location */
    const setNearMe = (isOn: boolean): Promise<void> =>
      site.chips.locator(".near-me-chip input").evaluate((input: HTMLInputElement, isChecked) => {
        input.checked = isChecked;
      }, isOn);
    const maintenance = site.chips.locator(".maintenance-menu > .chip");
    /** Gets the chips from left to right, or from top to bottom if they are on several lines */
    const getOrder = (): Promise<readonly string[]> =>
      site.chips.locator(".chip").evaluateAll((chips) =>
        chips
          .map((chip) => ({
            text: chip.textContent?.trim() ?? "",
            box: chip.getBoundingClientRect(),
          }))
          .sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left)
          .map(({ text }) => text.slice(0, 8).trim())
      );
    const usual = ["Près de", "Ouvertes", "Mises à", "2+ patin"];

    await site.open("/fr", null);
    expect(await getOrder()).toEqual(usual);
    await setNearMe(true);
    await site.press(open);
    expect(await getOrder(), "Near me and Open don't swap").toEqual(usual);
    await site.press(open);
    if (isMobile) {
      await site.press(multiple);
      expect(await getOrder()).toEqual(["Près de", "2+ patin", "Ouvertes", "Mises à"]);
      await site.press(multiple);
    }
    await setNearMe(false);

    await site.press(multiple);
    if (!isMobile) {
      expect(await getOrder(), "nothing moves on computers").toEqual(usual);
      return;
    }
    await expect(multiple).toBeInViewport({ ratio: 1 });
    expect(await getOrder()).toEqual(["2+ patin", "Près de", "Ouvertes", "Mises à"]);

    await site.press(maintenance);
    await site.press(site.chips.locator(".maintenance-menu label").last());
    await expect(maintenance, "slides back to the start").toBeInViewport({ ratio: 1 });
    expect((await getOrder()).slice(0, 3)).toEqual(["Mises à", "2+ patin", "Près de"]);
    await site.press(multiple);
    expect((await getOrder()).slice(0, 2)).toEqual(["Mises à", "Près de"]);

    await page.goto("/fr?updated=yesterday&multiple=true");
    await expect(maintenance).toBeInViewport({ ratio: 1 });
    await expect(multiple).toBeInViewport({ ratio: 0.7 });
  });
});

test("the switch above the results can be seen, and stays there", async ({
  site,
  page,
  isMobile,
}) => {
  await site.open("/fr", null, { areUndated: true });
  await page.goto("/fr?updated=7d");
  const list = isMobile ? "#mobile-list-scroller" : ".sidebar .rinks-list-container";
  const label = page.locator(`${list} .undated-switch`);
  if (isMobile) {
    await site.press(site.summary);
  }
  await expect(label).toHaveText("Inclure 10 patinoires sans heure de mise à jour");
  await expect(label).toBeInViewport({ ratio: 1 });
  /** Gets how far the row is from the sides of the list, and from its first card */
  const getGaps = (): Promise<readonly number[]> =>
    label.evaluate((element) => {
      const row = element.getBoundingClientRect();
      const box = element.parentElement?.getBoundingClientRect();
      const card = element.parentElement?.querySelector(".rink")?.getBoundingClientRect();
      return [
        row.left - (box?.left ?? NaN),
        row.top - (box?.top ?? NaN),
        (card?.top ?? NaN) - row.bottom,
      ];
    });
  const gaps = await getGaps();
  expect(gaps).toEqual([0, 0, 14]);
  await site.press(label);
  await expect(label.locator("input")).toBeChecked();
  await expect(page).toHaveURL(/updated=7d&undated=true$/);
  expect(await getGaps()).toEqual(gaps);
});

/**
 * Gets the texts that are hard to read against what is behind them, and how much they contrast with it.
 * It should be at least 4.5 (https://www.w3.org/TR/WCAG21/#contrast-minimum).
 */
function getFaintTexts(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => {
    const parse = (color: string): readonly number[] => color.match(/[\d.]+/g)?.map(Number) ?? [];
    const getLuminance = (color: string): number => {
      const [red = 0, green = 0, blue = 0] = parse(color).map((value) => {
        const share = value / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const getBackground = (element: Element | null): string => {
      if (!element) {
        return "rgb(255, 255, 255)";
      }
      const color = getComputedStyle(element).backgroundColor;
      return (parse(color)[3] ?? 1) === 1 ? color : getBackground(element.parentElement);
    };
    return [...document.body.querySelectorAll("*")].flatMap((element) => {
      const text = [...element.childNodes]
        .filter(({ nodeType }) => nodeType === Node.TEXT_NODE)
        .map(({ textContent }) => textContent?.trim())
        .join("");
      if (!text || !element.checkVisibility({ visibilityProperty: true })) {
        return [];
      }
      const [dark = 0, light = 0] = [getComputedStyle(element).color, getBackground(element)]
        .map(getLuminance)
        .sort((a, b) => a - b);
      const contrast = (light + 0.05) / (dark + 0.05);
      return contrast < 4.5 ? [`${contrast.toFixed(1)}: ${text}`] : [];
    });
  });
}

test.describe("on a device in dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("everything is dark and can be read", async ({ site, page, isMobile }) => {
    await site.open("/fr", null);
    const background = await page
      .locator(".app-header")
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).toBe("rgb(26, 38, 47)");
    if (isMobile) {
      await site.press(page.locator("#mobile-list-header"));
      await expect(site.rinks.first()).toBeInViewport();
    }
    expect(await getFaintTexts(page), "in the list").toEqual([]);

    await site.press(site.chips.locator("label").filter({ hasText: "2+ patinoires" }));
    await site.press(site.chips.locator(".maintenance-menu summary"));
    expect(await getFaintTexts(page), "in the filters").toEqual([]);
    await page.keyboard.press("Escape");

    await site.press(site.rinks.first());
    await expect(page.locator(".park-picture")).toBeVisible();
    expect(await getFaintTexts(page), "in a park's details").toEqual([]);

    await site.press(page.locator("#info-button"));
    await site.press(page.locator("#counting summary"));
    expect(await getFaintTexts(page), "in the information window").toEqual([]);

    await site.open("/fr", null, { ageMs: 3 * 60 * 60 * 1000, isCityDown: true });
    await expect(site.warning).toBeVisible();
    expect(await getFaintTexts(page), "in the warnings").toEqual([]);
  });

  test("visitors can choose light, also for the next time", async ({ site, page, isMobile }) => {
    await site.open("/fr", null);
    if (isMobile) {
      await page.setViewportSize({ width: 320, height: 640 });
    }
    await site.press(page.locator("#info-button"));
    const options = page.locator(".colors-options label");
    const tops = new Set<number | undefined>();
    for (const option of await options.all()) {
      await expect(option).toBeInViewport({ ratio: 1 });
      tops.add((await option.boundingBox())?.y);
    }
    expect(tops.size, "all in one row").toBe(1);
    const sheet = page.locator("#about-sheet");
    const overflow = await sheet.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow, "can't scroll sideways").toBe(0);

    await site.press(options.filter({ hasText: "Clair" }));
    const html = page.locator("html");
    await expect(html).not.toHaveClass(/dark/);
    // The chips fade to their new colors
    await expect.poll(() => getFaintTexts(page), "in the light information window").toEqual([]);

    // Without the site's own scripts, only the one at the top of the page can do it, before it shows
    await page.route(/\/public\/.*\.js$/, (route) => route.abort());
    await page.reload();
    await expect(html).not.toHaveClass(/dark/);
  });
});

test("the page about the bot fits on the screen", async ({ site, isMobile }) => {
  const { page } = site;
  if (isMobile) {
    await page.setViewportSize({ width: 320, height: 640 });
  }
  await page.goto("/bot");
  await expect(page.locator(".logo")).toBeInViewport({ ratio: 1 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, "can't scroll sideways").toBe(0);
});

test("everything fits on the screen and can be seen", async ({ site, page, isMobile }) => {
  await site.open("/fr", null);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, "can't scroll sideways").toBe(0);
  const logo = page.locator(".app-header .logo");
  await expect(logo).toBeInViewport({ ratio: 1 });
  const isAccentVisible = await logo.evaluate((svg) => {
    const accent = svg.lastElementChild ?? svg;
    const { left, top, width, height } = accent.getBoundingClientRect();
    // The logo lets presses through on phones, which would also hide it from this
    svg.closest("h1")?.style.setProperty("pointer-events", "auto");
    const shown = document.elementFromPoint(left + width / 2, top + height / 2);
    svg.closest("h1")?.style.removeProperty("pointer-events");
    return shown === accent;
  });
  expect(isAccentVisible, "nothing hides the accent").toBe(true);
  if (!isMobile) {
    await expect(site.search).toBeInViewport();
  }
  await expect(site.summary).toBeInViewport();
  await expectMenuVisible(site, site.chips.locator(".maintenance-menu"));

  const about = page.locator("#about-sheet");
  await expect(about).toBeHidden();
  await site.press(page.locator("#info-button"));
  await expect(about).toBeInViewport({ ratio: 0.9 });
  const countSwitch = page.locator("#count-visits");
  await expect(countSwitch).toBeHidden();
  await site.press(page.locator("#counting summary"));
  await expect(countSwitch, "scrolls to it if needed").toBeInViewport({ ratio: 1 });
  await site.press(countSwitch);
  await expect(countSwitch).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(about).toBeHidden();

  const firstRink = site.rinks.first();
  if (isMobile) {
    await expect(firstRink).not.toBeInViewport();

    // A filter shows the list halfway, and a park goes back to that
    const body = page.locator("body");
    await site.press(site.chips.locator("label").filter({ hasText: "Ouvertes" }));
    await expect(firstRink).toBeInViewport({ ratio: 1 });
    await site.press(firstRink);
    await expect(page.locator(".park-picture")).toBeInViewport({ ratio: 1 });
    await site.press(page.locator(".all-rinks"));
    await expect(firstRink).toBeInViewport({ ratio: 1 });
    await expect(body).toHaveClass(/list-half/);
    await site.press(site.chips.locator("label").filter({ hasText: "Ouvertes" }));

    await site.press(page.locator("#mobile-search-open"));
    await expect(site.search).toBeFocused();
    await expect(logo).toBeHidden();
    const height = page.viewportSize()?.height ?? NaN;
    await page.setViewportSize({ width: 320, height });
    const gap = await page.evaluate(() => {
      const placeholder = document.querySelector(".app-header .search-placeholder");
      const clear = document.querySelector("#mobile-search-clear svg");
      return clear && placeholder
        ? clear.getBoundingClientRect().left - placeholder.getBoundingClientRect().right
        : NaN;
    });
    expect(gap, "there is room for the placeholder").toBeGreaterThan(0);
    for (const button of ["#mobile-search-clear", "#info-button", ".language-link:not(.active)"]) {
      await expect(page.locator(button)).toBeInViewport({ ratio: 1 });
    }
  }
  await site.search.fill("jarry");
  await expect(firstRink).toContainText("Jarry");
  await expect(firstRink).toBeInViewport();
  await expect(site.search, "the results leave the search in reach").toBeInViewport();
});
