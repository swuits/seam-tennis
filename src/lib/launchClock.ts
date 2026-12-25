/** When the opening uncovers the app, so entrance animations wait for it instead of playing unseen. */
let revealAt = 0;

export const setReveal = (msFromNow: number): void => {
  revealAt = Date.now() + msFromNow;
};

/** Milliseconds until the app is visible (0 once it is). */
export const launchDelay = (): number => Math.max(0, revealAt - Date.now());
