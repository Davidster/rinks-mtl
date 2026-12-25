/**
 * Links with filters, the two languages, pulling the list open on phones, and other small things.
 */

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { countType, OPEN_COUNT, RINKS, Site, type SiteOptions } from "./site.js";

function open(t: TestContext, options: SiteOptions = {}): Promise<Site> {
  return Site.open(t, { drawing: null, ...options });
}

test("links with filters open with them, and keep them", async (t) => {
  const links = [
    ["?open=true", OPEN_COUNT],
    ["?types=Patinoire+avec+bandes&search=grier", 1],
    ["?open=true&types=Anneau+de+glace", 0],
    ["?open=nonsense&updated=nonsense&types=nonsense", RINKS.length],
  ] as const;
  assert.ok(countType("Patinoire avec bandes") > 1);
  for (const [query, count] of links) {
    const site = await open(t, { path: `/fr${query}` });
    assert.equal(site.rinks.length, count, query);
    assert.equal(site.query, query.includes("nonsense") ? "" : query);
  }
});

test("the list from the server is the same as the page's own, which replaces it", async (t) => {
  for (const isMobile of [false, true]) {
    const lists = [];
    for (const rinksInHtml of [[], RINKS, RINKS.slice(1)]) {
      const site = await open(t, { isMobile, rinksInHtml });
      lists.push(site.getAll(".rinks-list").map((list) => list.innerHTML));
    }
    assert.deepEqual(lists[1], lists[0]);
    assert.deepEqual(lists[2], lists[0], "Also if the server's list was old");
  }
});

test("the back button brings the filters back", async (t) => {
  const site = await open(t);
  await site.goBack("?open=true&updated=24h");
  assert.equal(site.query, "?open=true&updated=24h");
  await site.goBack("");
  assert.equal(site.rinks.length, RINKS.length);
});

test("is also in English", async (t) => {
  const site = await open(t, { path: "/en?open=true" });
  assert.match(site.summary, new RegExp(`^${OPEN_COUNT} of \\d+ rinks$`));
  assert.match(site.rinks[0]?.textContent ?? "", /Open/);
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
  await site.drag(header, -400, slow);
  expectOpen(true, "A long one is");
  await site.drag(header, 60, slow);
  expectOpen(true, "A small pull down isn't enough");
  await site.drag(header, 60, fast);
  expectOpen(false, "But a flick is");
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
