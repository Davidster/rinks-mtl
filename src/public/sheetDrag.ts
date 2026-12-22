// How far (as a part of the way) or how fast a sheet must be pulled to open or close
const PULL_DISTANCE = 0.3;
const PULL_SPEED = 0.5; // Pixels per millisecond
const SETTLE_MS = 200;

export interface DraggableSheet {
  /** The bottom sheet, which contains an element with the class sheet-handle */
  readonly sheet: HTMLElement;
  readonly isOpen: () => boolean;
  readonly setOpen: (isOpen: boolean) => void;
  /** Height of the part that stays on screen while the sheet is closed */
  readonly getPeekHeight: () => number;
  /** What dims the page behind the sheet, to fade out with it */
  readonly backdrop?: HTMLElement;
}

interface Drag {
  readonly startX: number;
  /** Where the finger was when the sheet started following it */
  readonly startY: number;
  /** How far down the sheet was then, from where it is when open */
  readonly startOffset: number;
  readonly isMoving: boolean;
  readonly offset: number;
  readonly speed: number;
  readonly lastTime: number;
}

/**
 * Checks if something between an element and the sheet is scrolled down, so that a pull should
 * scroll it back up rather than move the sheet.
 */
function isScrolled(target: EventTarget | null, sheet: HTMLElement): boolean {
  let element = target instanceof Element ? target : null;
  while (element && sheet.contains(element)) {
    if (element.scrollTop > 0) {
      return true;
    }
    element = element.parentElement;
  }
  return false;
}

/**
 * Stops the click that a mouse makes when it is let go of after dragging.
 */
function ignoreNextClick(): void {
  const stop = (event: Event): void => event.stopPropagation();
  window.addEventListener("click", stop, { capture: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }));
}

/**
 * Lets people pull a bottom sheet down to close it, and up to open it if a part of it stays on
 * screen: with a finger from anywhere that isn't scrolled, or with a mouse from the elements with
 * the class sheet-grip. It does nothing while the sheet's handle is hidden, which is when it isn't
 * shown as a bottom sheet.
 */
export function makeSheetDraggable({
  sheet,
  isOpen,
  setOpen,
  getPeekHeight,
  backdrop,
}: DraggableSheet): void {
  const handle = sheet.querySelector<HTMLElement>(".sheet-handle");
  if (!handle) {
    return;
  }

  let drag: Drag | null = null;
  let isSettling = false;
  const getClosedOffset = (): number => sheet.offsetHeight - getPeekHeight();

  const start = (event: Event, x: number, y: number): void => {
    if (isSettling || handle.offsetHeight === 0 || isScrolled(event.target, sheet)) {
      drag = null;
      return;
    }
    const startOffset = isOpen() ? 0 : getClosedOffset();
    drag = {
      startX: x,
      startY: y,
      startOffset,
      isMoving: false,
      offset: startOffset,
      speed: 0,
      lastTime: event.timeStamp,
    };
  };

  /** Returns whether the sheet is following the pointer */
  const move = (event: Event, x: number, y: number): boolean => {
    if (!drag) {
      return false;
    }
    if (!drag.isMoving) {
      const pull = isOpen() ? y - drag.startY : drag.startY - y;
      const vertical = Math.abs(y - drag.startY);
      const sideways = Math.abs(x - drag.startX);
      if (Math.max(vertical, sideways) < 3) {
        return false;
      }
      if (pull <= sideways) {
        drag = null; // Scrolling, or pulling the wrong way
        return false;
      }
      drag = { ...drag, startY: y, isMoving: true, lastTime: event.timeStamp };
      sheet.style.transition = "none";
    }
    const closedOffset = getClosedOffset();
    const offset = Math.min(closedOffset, Math.max(0, drag.startOffset + y - drag.startY));
    const elapsed = event.timeStamp - drag.lastTime;
    drag = {
      ...drag,
      offset,
      speed: elapsed > 0 ? (offset - drag.offset) / elapsed : drag.speed,
      lastTime: event.timeStamp,
    };
    sheet.style.transform = `translateY(${offset}px)`;
    if (backdrop) {
      // Its own color in the styles, fading out
      backdrop.style.backgroundColor = `rgba(20, 30, 40, ${0.45 * (1 - offset / closedOffset)})`;
    }
    return true;
  };

  /** Moves the sheet the rest of the way, or back. Returns whether it was being dragged. */
  const end = (event: Event, isCancelled: boolean): boolean => {
    const finished = drag;
    drag = null;
    if (!finished?.isMoving) {
      return false;
    }
    const wasOpen = isOpen();
    const direction = wasOpen ? 1 : -1;
    const closedOffset = getClosedOffset();
    const pulled = (direction * (finished.offset - finished.startOffset)) / closedOffset;
    // A pause before letting go isn't a flick
    const isRecent = event.timeStamp - finished.lastTime < 100;
    const speed = isRecent ? direction * finished.speed : 0;
    const isDone =
      !isCancelled && speed > -PULL_SPEED && (speed > PULL_SPEED || pulled > PULL_DISTANCE);
    const willBeOpen = isDone ? !wasOpen : wasOpen;

    const isMotionReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = isMotionReduced ? 0 : SETTLE_MS;
    isSettling = true;
    sheet.style.transition = `transform ${duration}ms ease-out`;
    sheet.style.transform = `translateY(${willBeOpen ? 0 : closedOffset}px)`;
    if (backdrop) {
      backdrop.style.transition = `background-color ${duration}ms ease-out`;
      backdrop.style.backgroundColor = willBeOpen ? "" : "transparent";
    }
    setTimeout(() => {
      if (willBeOpen !== wasOpen) {
        setOpen(willBeOpen);
      }
      // The styles for the new state put everything where it already is
      sheet.style.transition = "";
      sheet.style.transform = "";
      if (backdrop) {
        backdrop.style.transition = "";
        backdrop.style.backgroundColor = "";
      }
      isSettling = false;
    }, duration);
    return true;
  };

  // Touch events rather than pointer events, which end as soon as the browser scrolls
  sheet.addEventListener(
    "touchstart",
    (event) => {
      const touch = event.touches[0];
      if (touch && event.touches.length === 1) {
        start(event, touch.clientX, touch.clientY);
      }
    },
    { passive: true }
  );
  sheet.addEventListener(
    "touchmove",
    (event) => {
      const touch = event.touches[0];
      if (touch && move(event, touch.clientX, touch.clientY)) {
        event.preventDefault(); // Don't scroll, refresh the page or tap what is under the finger
      }
    },
    { passive: false }
  );
  sheet.addEventListener("touchend", (event) => end(event, false));
  sheet.addEventListener("touchcancel", (event) => end(event, true));

  // With a mouse, the rest of the sheet has text to select and cards to click
  sheet.addEventListener("pointerdown", (downEvent) => {
    const target = downEvent.target instanceof Element ? downEvent.target : null;
    if (
      downEvent.pointerType !== "mouse" ||
      downEvent.button !== 0 ||
      !target?.closest(".sheet-grip")
    ) {
      return;
    }
    start(downEvent, downEvent.clientX, downEvent.clientY);

    // The mouse can leave the sheet while dragging
    const handleMove = (event: PointerEvent): void => {
      move(event, event.clientX, event.clientY);
    };
    const handleEnd = (event: PointerEvent): void => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleEnd);
      window.removeEventListener("pointercancel", handleEnd);
      if (end(event, event.type === "pointercancel")) {
        ignoreNextClick();
      }
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleEnd);
    window.addEventListener("pointercancel", handleEnd);
  });
}
