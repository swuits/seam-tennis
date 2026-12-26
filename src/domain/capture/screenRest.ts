/**
 * When the screen may rest during a match. On the phones most people have (OLED), a black pixel is
 * switched off, so a black screen saves battery and heat while the camera keeps filming.
 */

export type Rest = 'none' | 'dim' | 'black';

/** Long enough to step away from the phone, short enough to matter. */
export const BLACK_AFTER_MS = 15_000;
export const DIM_AFTER_MS = 40_000;

export interface RestInput {
  /** The player's choice. */
  blackScreen: boolean;
  /** The phone is hot or short of battery. */
  needsRest: boolean;
  /** Video is really being captured, not starting, paused or reconnecting. */
  capturing: boolean;
  /** Something on screen needs the player: a question, a warning, the end of the match. */
  needsPlayer: boolean;
}

/** How the screen should rest once nobody has touched it for a while, and after how long. */
export function planRest({ blackScreen, needsRest, capturing, needsPlayer }: RestInput): { rest: Rest; afterMs: number } {
  // A black screen must always mean "recording". If it isn't, the player has to see that.
  if (needsPlayer || !capturing) return { rest: 'none', afterMs: 0 };
  if (blackScreen) return { rest: 'black', afterMs: BLACK_AFTER_MS };
  return needsRest ? { rest: 'dim', afterMs: DIM_AFTER_MS } : { rest: 'none', afterMs: 0 };
}
