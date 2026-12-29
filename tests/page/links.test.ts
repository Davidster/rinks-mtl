/**
 * Links with filters, the two languages, pulling the list open on phones, and other small things.
 */

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { homePage } from "../../src/pages/home.js";
import { JSDOM } from "./loadJsdom.js";
import { getType, OPEN_COUNT, PLACES, RINKS, Site, type SiteOptions } from "./site.js";

function open(t: TestContext, options: SiteOptions = {}): Promise<Site> {
  return Site.open(t, { drawing: null, ...options });
}

test("links with filters open with them, and keep them", async (t) => {
  const links = [
    ["?open=true", PLACES.filter((place) => place.isOpen).length],
    ["?types=Patinoire+avec+bandes&search=grier", 1],
    ["?open=true&types=Anneau+de+glace", 0],
    ["?open=nonsense&updated=nonsense&types=nonsense", PLACES.length],
  ] as const;
  assert.ok(getType("Patinoire avec bandes").length > 1);
  for (const [query, count] of links) {
    const site = await open(t, { path: `/fr${query}` });
    assert.equal(site.cards.length, count, query);
    assert.equal(site.query, query.includes("nonsense") ? "" : query);
  }
});

test("the list from the server is the same as the page's own, which replaces it", async (t) => {
  for (const isMobile of [false, true]) {
    const lists = [];
    for (const rinksInHtml of [undefined, RINKS, RINKS.slice(1)]) {
      const site = await open(t, { isMobile, rinksInHtml });
      lists.push(site.getAll(".rinks-list").map((list) => list.innerHTML));
    }
    assert.deepEqual(lists[1], lists[0]);
    assert.deepEqual(lists[2], lists[0], "Also if the server's list was old");
  }
});

test("the server's search and filters are the same as the page's own, so nothing moves", async (t) => {
  for (const query of [
    "",
    "?open=true&updated=today",
    "?updated=24h",
    "?multiple=true&types=Anneau+de+glace&search=%22%3Cparc",
    "?types=Anneau+de+glace,Patinoire+avec+bandes,nonsense&updated=7d",
  ]) {
    const site = await open(t, { path: `/fr${query}` });
    const { document } = new JSDOM(homePage("fr", { rinks: RINKS, query })).window;
    assert.deepEqual(readFilters(document), readFilters(site.document), query);
  }
});

/** Gets everything about the search and filters that can be seen before opening a menu */
function readFilters(document: Document): readonly unknown[] {
  return [
    document.querySelector(".app-header")?.classList.contains("searching"),
    ...[...document.querySelectorAll(".chip")].map((chip) => [
      chip.textContent?.replace(/\s+/g, " ").trim(),
      chip.querySelector("input")?.checked,
      chip.parentElement?.classList.contains("has-selection"),
    ]),
    ...[...document.querySelectorAll<HTMLInputElement>(".search-box input")].map(
      ({ value, parentElement }) => [
        value,
        parentElement?.querySelector(".search-box-clear")?.classList.contains("hidden"),
      ]
    ),
    ...[...document.querySelectorAll<HTMLInputElement>(".maintenance-menu input:checked")].map(
      ({ value }) => value
    ),
  ];
}

test("is also in English", async (t) => {
  const site = await open(t, { path: "/en?open=true" });
  assert.match(site.summary, new RegExp(`^${OPEN_COUNT} of \\d+ rinks$`));
  assert.match(site.cards[0]?.textContent ?? "", /Open/);
});

test("the update time and the information window", async (t) => {
  const site = await open(t);
  const time = site.get("#rinks-list .updated-time");
  const short = time.textContent;
  await site.press(time);
  assert.match(time.textContent ?? "", /\d+ \S+ 2026/, "Shows the full date");
  await site.press(time);
  assert.equal(time.textContent, short);

  const overlay = site.get("#about-overlay");
  for (const close of [
    () => site.press("#about-close"),
    () => site.press(overlay),
    () => site.pressKey("Escape"),
  ]) {
    await site.press("#info-button");
    assert.ok(overlay.classList.contains("open"));
    assert.equal(site.get("#about-sheet").getAttribute("role"), "dialog");
    await close();
    assert.ok(!overlay.classList.contains("open"));
    assert.equal(site.document.activeElement?.id, "info-button");
  }
});

test("phone: the list opens and closes by pressing, with Escape, or by pulling it", async (t) => {
  const site = await open(t, { isMobile: true });
  const header = "#mobile-list-header";
  const expectOpen = (isOpen: boolean, message?: string): void => {
    assert.equal(site.isListOpen, isOpen, message);
    assert.equal(site.get("#list-toggle").getAttribute("aria-expanded"), String(isOpen));
  };
  expectOpen(false);
  for (const close of [
    () => site.press(header),
    () => site.press("#mobile-list"), // The map above the list
    () => site.pressKey("Escape"),
  ]) {
    await site.press(header);
    expectOpen(true);
    await close();
    expectOpen(false);
  }

  const [slow, fast] = [0.2, 2];
  await site.drag(header, -60, slow);
  expectOpen(false, "A small pull up isn't enough");
  assert.equal(site.isListHalf, false);
  await site.drag(header, -300, slow);
  assert.ok(site.isListHalf, "A longer one opens it halfway");
  await site.press(header);
  expectOpen(true);
  await site.press(header);
  await site.drag(header, -500, slow);
  expectOpen(true, "A long one opens it all the way");
  await site.drag(header, 40, slow);
  expectOpen(true, "A small pull down isn't enough");
  await site.drag(header, 40, fast);
  assert.ok(site.isListHalf, "But a flick is");
  await site.drag(header, 40, fast);
  assert.equal(site.isListHalf, false);
  expectOpen(false);
  await site.drag(header, 60, fast);
  expectOpen(false, "Pulling the wrong way does nothing");

  // Escape closes a menu before the list
  await site.press(header);
  const menu = site.get("#mobile-chips .maintenance-menu");
  menu.setAttribute("open", "");
  await site.pressKey("Escape");
  assert.ok(!menu.hasAttribute("open"));
  expectOpen(true);
  await site.pressKey("Escape");
  expectOpen(false);
});
