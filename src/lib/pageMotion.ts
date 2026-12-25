/** Moving between pages. On iOS and Android the native stack does this; see pageMotion.web.ts. */

/** Runs a navigation. In a browser, the pages then move from one to the other. */
export const movePage = (navigate: () => void, _to?: string | null, _back?: boolean): void => navigate();

/** Where the app is going while a navigation is still on its way, if that is known. */
export const headedTo = (): string | null => null;

/** Animates every navigation in the browser, however it starts. Returns how to stop. */
export const installPageMotion = (_isReduced: () => boolean): (() => void) => () => undefined;

/** Called when the page at `path` is on screen. */
export const pageShown = (_path: string): void => undefined;

/** True while a page is being put in place by a page transition: it needs no entrance of its own. */
export const arrivesWithPage = (): boolean => false;

/** Calls back when the page has stopped moving. Returns how to cancel. */
export const whenLanded = (then: () => void): (() => void) => {
  then();
  return () => undefined;
};

/** Browsers move whole pages; the navigators must not animate as well. */
export const browserMovesPages = false;
