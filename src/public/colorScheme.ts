/**
 * Whether the page is dark, which follows the device's setting unless the visitor chose otherwise in the
 * information window. A script at the top of the page sets this before it shows (see pages/home.ts).
 */

/** Where the browser remembers the visitor's choice: "light" or "dark", or nothing to follow the device */
export const COLORS_KEY = "colors";

// iPhones switch to the other colors and back when a page goes to the background, to take pictures of it
const SWITCH_DELAY_MS = 500;

export function isDarkPage(): boolean {
  return document.documentElement.classList.contains("dark");
}

/**
 * Changes the page's colors when the visitor chooses others, and when the device switches to dark mode or
 * back if the page follows it. If nobody sees the page, it waits until someone does, since each switch
 * loads a new map.
 * @param onSwitch - Called after the page's colors changed
 */
export function followColorScheme(onSwitch: () => void): void {
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const options = [...document.querySelectorAll<HTMLInputElement>('input[name="colors"]')];
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let choice: string | null = null;

  const update = (): void => {
    if (document.visibilityState !== "visible") {
      return;
    }
    try {
      choice = window.localStorage.getItem(COLORS_KEY); // Another tab can change it
    } catch {
      // The browser blocks storage, so the choice only lasts until the page closes
    }
    const isChosen = choice === "light" || choice === "dark";
    for (const option of options) {
      option.checked = option.value === (isChosen ? choice : "auto");
    }
    const isDark = isChosen ? choice === "dark" : darkQuery.matches;
    if (isDark !== isDarkPage()) {
      document.documentElement.classList.toggle("dark", isDark);
      onSwitch();
    }
  };
  const updateSoon = (): void => {
    if (timeout) {
      clearTimeout(timeout);
    }
    timeout = setTimeout(update, SWITCH_DELAY_MS);
  };
  for (const option of options) {
    option.addEventListener("change", () => {
      choice = option.value === "auto" ? null : option.value;
      try {
        if (choice) {
          window.localStorage.setItem(COLORS_KEY, choice);
        } else {
          window.localStorage.removeItem(COLORS_KEY);
        }
      } catch {
        // See above
      }
      update();
    });
  }
  darkQuery.addEventListener("change", updateSoon);
  document.addEventListener("visibilitychange", updateSoon);
  update();
}
