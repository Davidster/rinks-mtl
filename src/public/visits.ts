/**
 * Counts which pages people open and what they press, with GoatCounter. Its script is count.js, an exact
 * copy of https://gc.zgo.at/count.js. The server only puts it in the live site's page, so nothing is
 * counted anywhere else. Without it, like when an ad blocker stops it, this does nothing.
 *
 * What people search for and where they are must never be sent (see AGENTS.md).
 */

interface Visit {
  /** A page's address without its query, or a click's name */
  readonly path: string;
  readonly title: string;
  readonly referrer: string;
  readonly event: boolean;
}

/** What count.js adds to the window */
interface GoatCounter {
  get_data: (visit: Visit) => object;
  readonly count: (visit: Visit) => void;
}

declare global {
  interface Window {
    goatcounter?: GoatCounter;
  }
}

/**
 * All that may be sent: the path, title, referrer, whether it is a click, the screen's width, and
 * whether the browser looks like a bot. By itself, count.js also sends "q", the address's whole query,
 * which can have what someone searched for.
 */
const SENT_FIELDS: readonly string[] = ["p", "t", "r", "e", "s", "b"];

/** Where the browser remembers that a visitor doesn't want to be counted. Read by count.js. */
const OFF_KEY = "skipgc";
const OFF_VALUE = "t";

const script = document.querySelector<HTMLScriptElement>("script[data-goatcounter]");
let counter: GoatCounter | null = null;
/** What to send once count.js has loaded and the page is on screen */
const waiting: Visit[] = [];
let hasCountedPage = false;
let hasCountedSearch = false;

/**
 * Starts using count.js, if it has loaded.
 */
function start(): void {
  const loaded = window.goatcounter;
  if (!script || counter || !loaded) {
    return;
  }
  const getData = loaded.get_data;
  loaded.get_data = (visit) =>
    Object.fromEntries(
      Object.entries(getData(visit)).filter(([field]) => SENT_FIELDS.includes(field))
    );
  counter = loaded;
  sendWaiting();
}

function sendWaiting(): void {
  // Browsers can load pages that nobody ever looks at
  if (!counter || document.visibilityState !== "visible") {
    return;
  }
  try {
    for (const visit of waiting.splice(0)) {
      counter.count(visit);
    }
  } catch {
    // It fails in browsers that block storage. Counting must never break the site.
  }
}

function add(visit: Visit): void {
  if (script) {
    waiting.push(visit);
    sendWaiting();
  }
}

/**
 * Gets the address of the page that the visitor came from, without its query, which can have what they
 * searched for. Empty if it is one of ours, like after changing the language.
 */
function getReferrer(): string {
  const [address = ""] = document.referrer.split(/[?#]/, 1);
  return address.startsWith(`${window.location.origin}/`) ? "" : address;
}

/**
 * Counts a page, once its title is the right one.
 * @param path - Its address, without the query
 */
export function countPage(path: string): void {
  const referrer = hasCountedPage ? "" : getReferrer();
  hasCountedPage = true;
  add({ path, title: document.title, referrer, event: false });
}

function countClick(name: string | undefined): void {
  if (name) {
    add({ path: name, title: "", referrer: "", event: true });
  }
}

/**
 * Counts when visitors press or use anything that has a data-count attribute, which is its name in
 * GoatCounter. Chips and options only count when they are turned on, and the search only once.
 */
export function initClickCounts(): void {
  const handleClick = ({ target, button }: MouseEvent): void => {
    const element = target instanceof Element ? target.closest<HTMLElement>("[data-count]") : null;
    const isRightClick = button === 2;
    if (element && !isRightClick && !(element instanceof HTMLInputElement)) {
      countClick(element.dataset.count);
    }
  };
  document.addEventListener("click", handleClick);
  document.addEventListener("auxclick", handleClick); // The middle button, which opens links in new tabs

  // Unlike "change", the site's own code never causes this event
  document.addEventListener("input", ({ target }) => {
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    if (target.type !== "text") {
      if (target.checked) {
        countClick(target.dataset.count);
      }
    } else if (!hasCountedSearch && target.value.trim()) {
      hasCountedSearch = true;
      countClick(target.dataset.count);
    }
  });
}

/**
 * Sets up the switch in the information window that turns counting off, in this browser. It does the same
 * as opening the site with #toggle-goatcounter, which is part of count.js. Turning it off is the last thing
 * that is counted.
 */
export function initCountSwitch(): void {
  const element = document.getElementById("count-visits");
  if (!(element instanceof HTMLInputElement)) {
    return;
  }
  const update = (): void => {
    try {
      element.checked = window.localStorage.getItem(OFF_KEY) !== OFF_VALUE;
    } catch {
      // The browser blocks storage, so count.js doesn't count, and the choice can't be saved
      element.checked = false;
      element.disabled = true;
    }
  };
  update();
  script?.addEventListener("load", update);
  element.addEventListener("change", () => {
    try {
      if (element.checked) {
        window.localStorage.removeItem(OFF_KEY);
      } else {
        countClick("analytics-off"); // First, since nothing is sent after the next line
        window.localStorage.setItem(OFF_KEY, OFF_VALUE);
      }
    } catch {
      // Then update shows that nothing changed
    }
    update();
  });
}

start();
script?.addEventListener("load", start);
document.addEventListener("visibilitychange", sendWaiting);
