/**
 * Where a park's details are shown: in place of the list in the sidebar on computers, and on phones
 * in a sheet that rises halfway, so that the map is still usable. It can be pulled up all the way, or
 * down until only the park's name and address show, without the picture. What it looks like is in the styles, which use the
 * body's classes details-open, details-full and details-low.
 */

import { isPlainClick } from "./parkLinks.js";
import { HALF_OFFSET, makeSheetDraggable } from "./sheetDrag.js";

// When the sheet is pulled down: above the name, where the grip is (also in the styles), and below the
// address
const LOW_TOP = 21;
const LOW_PADDING = 8;
const GRIP_HEIGHT = 24;

/** Where a phone's sheet can be, from high to low */
const STOPS = ["full", "half", "low"] as const;
type Stop = (typeof STOPS)[number];

export interface DetailsPanel {
  /**
   * Shows a park's details, halfway up on phones.
   * @param shouldFocus - Whether to move the keyboard's place to them
   */
  open(html: string, options: { readonly shouldFocus: boolean }): void;
  /** Replaces the details that are shown, and keeps the scroll position and the keyboard's place */
  update(html: string): void;
  close(): void;
  /** Moves the sheet back to halfway */
  showHalf(): void;
  /** Gets the height of what shows of a phone's sheet if it is pulled down, or 0 if it isn't */
  getLowHeight(): number;
  /** Whether the keyboard's place is in the details */
  hasFocus(): boolean;
  /** Gets how far from the top of the screen the sheet is when it is halfway */
  getHalfTop(): number;
}

interface DetailsHandlers {
  /** Called when what getLowHeight returns may have changed */
  readonly onLowHeightChange: () => void;
  readonly onAllRinks: () => void;
  /** Called when a park near the one that is shown is pressed */
  readonly onPark: (locationKey: string) => void;
  /** Called when the button that turns the filters off is pressed */
  readonly onShowHidden: () => void;
}

/**
 * Sets up the panel, which is closed at first, unless this is a park's page. Then the server already
 * put the details in it.
 */
export function createDetailsPanel({
  onLowHeightChange,
  onAllRinks,
  onPark,
  onShowHidden,
}: DetailsHandlers): DetailsPanel | null {
  const panel = document.getElementById("details");
  const grip = document.getElementById("details-grip");
  const content = document.getElementById("details-content");
  const mobileList = document.getElementById("mobile-list");
  const desktopList = document.querySelector(".sidebar > .rinks-list-container");
  if (!panel || !grip || !content || !mobileList || !desktopList) {
    return null;
  }

  const { classList } = document.body;
  const isOpen = (): boolean => classList.contains("details-open");
  const getStop = (): Stop => STOPS.find((stop) => classList.contains(`details-${stop}`)) ?? "half";
  const getHalfOffset = (): number => panel.offsetHeight * HALF_OFFSET;
  const measureLowHeight = (): number => {
    const name = content.querySelector<HTMLElement>(".park-name");
    const address = content.querySelector<HTMLElement>(".park-address");
    if (!name || !address) {
      return 0;
    }
    // The name may take more lines there, since the button is next to it
    content.classList.add("measuring-low");
    const height = address.offsetTop + address.offsetHeight - name.offsetTop;
    content.classList.remove("measuring-low");
    return content.offsetTop + LOW_TOP + height + LOW_PADDING;
  };
  const getOffsets = (): readonly number[] => {
    const half = getHalfOffset();
    return [0, half, Math.max(half, panel.offsetHeight - measureLowHeight())];
  };
  const setLowHeight = (): void =>
    document.documentElement.style.setProperty("--details-low-height", `${measureLowHeight()}px`);
  const updateLowHeight = (): void => {
    setLowHeight();
    onLowHeightChange();
  };
  const setStop = (stop: Stop): void => {
    if (stop !== "full") {
      content.scrollTop = 0;
    }
    setLowHeight(); // First, so that the sheet goes to the right place
    classList.toggle("details-full", stop === "full");
    classList.toggle("details-low", stop === "low");
    onLowHeightChange();
  };
  const getFocusable = (): readonly HTMLElement[] =>
    Array.from(content.querySelectorAll<HTMLElement>("a, button, [tabindex]"));

  let shownHtml = "";
  let listScrollTop = 0; // Browsers forget it while the list is hidden

  makeSheetDraggable({
    sheet: panel,
    getStops: getOffsets,
    getStop: () => STOPS.indexOf(getStop()),
    setStop: (index) => setStop(STOPS[index] ?? "half"),
    loweredProperty: "--lowered",
  });
  content.addEventListener("scroll", () => {
    const nameTop = content.querySelector<HTMLElement>(".park-name")?.offsetTop ?? 0;
    grip.classList.toggle("past-picture", content.scrollTop > nameTop - GRIP_HEIGHT);
  });
  grip.addEventListener("click", () => setStop(getStop() === "half" ? "full" : "half"));
  window.addEventListener("resize", () => {
    if (isOpen()) {
      updateLowHeight(); // The name can wrap differently
    }
  });

  // What the keyboard goes to may be in the part that is off screen, so raise the sheet. This doesn't
  // look at where it is now, since the sheet may still be rising.
  content.addEventListener("focusin", (event) => {
    if (event.target instanceof Element) {
      const fromTop =
        event.target.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
      if (fromTop > panel.offsetHeight - getHalfOffset()) {
        setStop("full");
      } else if (getStop() === "low" && fromTop > measureLowHeight()) {
        setStop("half");
      }
    }
  });

  content.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const locationKey = target?.closest<HTMLElement>(".rink")?.dataset.locationKey;
    if (target?.closest("a") && !isPlainClick(event)) {
      return;
    }
    if (target?.closest(".all-rinks")) {
      event.preventDefault();
      onAllRinks();
    } else if (target?.closest(".show-hidden-rinks")) {
      onShowHidden();
    } else if (locationKey && !target?.closest(".updated-time")) {
      event.preventDefault();
      onPark(locationKey);
    } else if (getStop() === "low") {
      setStop("half");
    }
  });

  if (isOpen()) {
    setLowHeight();
  }

  return {
    open: (html, { shouldFocus }) => {
      if (!isOpen()) {
        listScrollTop = desktopList.scrollTop;
      }
      shownHtml = html;
      content.innerHTML = html;
      classList.add("details-open");
      // On computers, the details slide in, also when going from one park to another
      content.classList.remove("appearing");
      content.getBoundingClientRect(); // Makes the browser notice, so that they slide in again
      content.classList.add("appearing");
      setStop("half");
      mobileList.inert = true; // It is behind the sheet
      if (shouldFocus) {
        content.querySelector<HTMLElement>(".park-name")?.focus({ preventScroll: true });
      }
    },
    update: (html) => {
      if (html === shownHtml) {
        return;
      }
      const { scrollTop } = content;
      const focusedIndex = getFocusable().findIndex(
        (element) => element === document.activeElement
      );
      shownHtml = html;
      content.classList.remove("appearing");
      content.innerHTML = html;
      content.scrollTop = scrollTop;
      getFocusable()[focusedIndex]?.focus({ preventScroll: true });
      updateLowHeight();
    },
    close: () => {
      classList.remove("details-open", "details-full", "details-low");
      onLowHeightChange();
      mobileList.inert = false;
      desktopList.scrollTop = listScrollTop;
    },
    showHalf: () => setStop("half"),
    getLowHeight: () => (getStop() === "low" ? measureLowHeight() : 0),
    hasFocus: () => panel.contains(document.activeElement),
    getHalfTop: () => panel.offsetTop + getHalfOffset(),
  };
}
