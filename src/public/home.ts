/**
 * Home page initialization and event handlers.
 */

import { makeSheetDraggable } from "./sheetDrag.js";
import { initClickCounts, initCountSwitch } from "./visits.js";

/**
 * Makes the language picker's links keep the filters. While a park is open, they go to its page (see
 * map.ts).
 */
function initLanguagePicker(): void {
  const langLinks = document.querySelectorAll<HTMLAnchorElement>(".language-link");
  langLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      window.location.href = `${link.getAttribute("href")}${window.location.search}`;
    });
  });
}

/**
 * Initializes the about sheet, opened by the info button next to the language picker: a centred
 * card on desktop, a bottom sheet on mobile.
 */
function initAboutSheet(): void {
  const overlay = document.getElementById("about-overlay");
  const sheet = document.getElementById("about-sheet");
  const closeButton = document.getElementById("about-close");
  const infoButton = document.getElementById("info-button");
  if (!overlay || !sheet || !closeButton || !infoButton) {
    return;
  }

  const isOpen = (): boolean => overlay.classList.contains("open");

  const open = (): void => {
    overlay.classList.add("open");
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    // Focus the sheet rather than its close button, so that no focus ring shows
    sheet.focus({ preventScroll: true });
  };

  const close = (): void => {
    overlay.classList.remove("open");
    sheet.removeAttribute("role");
    sheet.removeAttribute("aria-modal");
    infoButton.focus({ preventScroll: true });
  };

  // On small screens, what this opens is below the end of the sheet
  const counting = document.getElementById("counting");
  counting?.addEventListener("toggle", () => {
    if (counting.hasAttribute("open")) {
      sheet.scrollTop = sheet.scrollHeight;
    }
  });

  closeButton.addEventListener("click", close);
  infoButton.addEventListener("click", open);
  makeSheetDraggable({
    sheet,
    getStops: () => [0, sheet.offsetHeight],
    getStop: () => (isOpen() ? 0 : 1),
    setStop: (stop) => (stop === 0 ? open() : close()),
    backdrop: overlay,
  });
  overlay.addEventListener("click", (e) => {
    // Tapping the dimmed map above the sheet closes it
    if (e.target === overlay) {
      close();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen()) {
      close();
    }
  });
}

/**
 * Closes an open filter chip menu (the rink type list) when clicking outside it or pressing
 * Escape, as people expect of a dropdown. A native details element stays open otherwise.
 */
function initChipMenus(): void {
  const openMenus = (): HTMLDetailsElement[] =>
    Array.from(document.querySelectorAll<HTMLDetailsElement>("details.chip-menu[open]"));

  document.addEventListener("click", (e) => {
    const target = e.target instanceof Node ? e.target : null;
    openMenus().forEach((menu) => {
      if (target && !menu.contains(target)) {
        menu.open = false;
      }
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") {
      return;
    }
    openMenus().forEach((menu) => {
      menu.open = false;
      // Scrolling to it would stop the row from sliding to its start (see initMobileChips) in Safari
      menu.querySelector("summary")?.focus({ preventScroll: true });
    });
  });

  // A chip's clear button turns its filter off, without opening or closing the menu
  document.addEventListener("click", (e) => {
    const button = e.target instanceof Element ? e.target.closest(".chip-clear") : null;
    const menu = button?.closest<HTMLDetailsElement>("details.chip-menu");
    if (!menu) {
      return;
    }
    e.preventDefault(); // The button is inside the summary, which would toggle the menu
    menu.open = false;

    const select = menu.querySelector("select");
    if (select) {
      select.value = "all";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    // The type checkboxes each call the filter code on change, which reads them all
    const checked = Array.from(
      menu.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')
    );
    checked.forEach((checkbox) => (checkbox.checked = false));
    checked[0]?.dispatchEvent(new Event("change", { bubbles: true }));
  });

  // The maintenance menu's radios drive its hidden select, which the filter code listens to
  document.addEventListener("change", (e) => {
    const radio = e.target;
    if (!(radio instanceof HTMLInputElement) || radio.type !== "radio") {
      return;
    }
    const menu = radio.closest<HTMLDetailsElement>("details.maintenance-menu");
    const select = menu?.querySelector("select");
    if (!menu || !select) {
      return;
    }
    select.value = radio.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    menu.open = false;
  });
}

/**
 * Slides the phone's row of chips back to its start when a filter is turned on, since the CSS puts
 * the filters that are on there. While a menu is open, no chip moves: people can still be picking
 * rink types, and the menu's chip shows how many.
 */
function initMobileChips(): void {
  const row = document.querySelector<HTMLElement>(".mobile-chips-scroller");
  if (!row) {
    return;
  }
  const menus = Array.from(row.querySelectorAll<HTMLDetailsElement>("details.chip-menu"));
  const isOn = (menu: HTMLElement): boolean => menu.classList.contains("has-selection");
  const slideToStart = (): void => {
    row.scrollLeft = 0;
  };

  row.addEventListener("change", (e) => {
    const input = e.target;
    if (
      input instanceof HTMLInputElement &&
      input.matches(".chip:not(.near-me-chip) > .chip-input") &&
      input.checked
    ) {
      slideToStart();
    }
  });

  const handleToggle = (): void => {
    const openMenu = menus.find((menu) => menu.open);
    if (openMenu) {
      openMenu.style.order ||= isOn(openMenu) ? "-1" : "0";
      return;
    }
    const wasTurnedOn = menus.some((menu) => menu.style.order === "0" && isOn(menu));
    menus.forEach((menu) => (menu.style.order = ""));
    if (wasTurnedOn) {
      slideToStart();
    }
  };
  menus.forEach((menu) => menu.addEventListener("toggle", handleToggle));
}

/**
 * Tapping when a rink was updated swaps its short form ("yesterday 3:41 p.m.") for the full date and
 * time, and back. A mouse also shows the full form on hover, which touch screens don't have.
 */
function initUpdatedTimes(): void {
  document.addEventListener("click", (e) => {
    const time = e.target instanceof Element ? e.target.closest(".updated-time") : null;
    if (!(time instanceof HTMLElement)) {
      return;
    }
    const { short, full } = time.dataset;
    if (short !== undefined && full !== undefined) {
      time.textContent = time.textContent === full ? short : full;
    }
  });
}

/**
 * Centers the text typed in the mobile search bar on its capitals, like the rest of the bar. Fonts
 * place their letters higher or lower in a line, and CSS can't correct that inside an input, so this
 * measures the font and tells the CSS how far to move the text.
 */
function initSearchTextAlignment(): void {
  const input = document.getElementById("mobile-search-input");
  const context = document.createElement("canvas").getContext("2d");
  if (!input || !context) {
    return;
  }

  const align = (): void => {
    const { fontSize, fontFamily } = window.getComputedStyle(input);
    const measuredSize = 1000; // Small text is measured in whole pixels, which is too rough
    context.font = `${measuredSize}px ${fontFamily}`;
    const { fontBoundingBoxAscent, fontBoundingBoxDescent, actualBoundingBoxAscent } =
      context.measureText("H");
    const scale = parseFloat(fontSize) / measuredSize;
    // How far the baseline is below the middle of the line, and should be. Browsers round the
    // font's ascent and descent when they lay out a line.
    const baseline =
      (Math.round(fontBoundingBoxAscent * scale) - Math.round(fontBoundingBoxDescent * scale)) / 2;
    const centeredBaseline = (actualBoundingBoxAscent * scale) / 2;
    // Browsers place the line itself with some rounding, so smaller corrections aren't reliable
    const shift = Math.round(centeredBaseline - baseline);
    document.documentElement.style.setProperty("--search-text-shift", `${shift}px`);
  };
  align();
  window.addEventListener("resize", align); // The mobile layout has a different font size
}

/**
 * Initializes all home page functionality.
 */
function init(): void {
  initSearchTextAlignment();
  initLanguagePicker();
  initAboutSheet();
  initChipMenus();
  initMobileChips();
  initUpdatedTimes();
  initClickCounts();
  initCountSwitch();
}

// Initialize when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
