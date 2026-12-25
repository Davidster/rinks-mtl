/**
 * What the browser's back button does: from a park, it goes back to the list. Going from one park to
 * another doesn't add to the history, so that it is always one step.
 */

/** What the browser remembers with each page in its history */
interface EntryState {
  /** Whether a phone's list was open when leaving it for a park */
  readonly isListOpen?: boolean;
  /** Whether the step before this park is the list, rather than another site */
  readonly isAfterList?: boolean;
}

function getState(): EntryState {
  return (window.history.state as EntryState | null) ?? {};
}

/**
 * Changes the address without adding to the history.
 */
export function updateAddress(url: string): void {
  window.history.replaceState(window.history.state, "", url);
}

/**
 * Changes the address to a park's.
 */
export function goToPark(
  url: string,
  { isFromPark, isListOpen }: { readonly isFromPark: boolean; readonly isListOpen: boolean }
): void {
  if (isFromPark) {
    updateAddress(url);
    return;
  }
  const listState: EntryState = { isListOpen };
  const parkState: EntryState = { isAfterList: true };
  window.history.replaceState(listState, "", window.location.href);
  window.history.pushState(parkState, "", url);
}

/**
 * Changes the address from a park's to the list's. This goes back if the visitor came from there,
 * which the browser does a bit later, with a popstate event.
 */
export function goToList(url: string): void {
  if (getState().isAfterList) {
    window.history.back();
  } else {
    updateAddress(url);
  }
}

/**
 * Whether a phone's list was open when the visitor left it, after going back to it.
 */
export function wasListOpen(): boolean {
  return getState().isListOpen ?? false;
}
