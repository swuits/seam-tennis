/**
 * Keep-ups, the little game in a service box on Home: hit the ball each time it drops. Every hit
 * makes the next one a bit quicker. Swing while it is still going up and you miss it.
 */
const FIRST_MS = 1150;
const QUICKEST_MS = 560;
const QUICKER = 0.965;

/** From here on in its flight (0 hit, 1 on the floor) the ball is low enough to reach. */
const IN_REACH = 0.62;
/** A little late still counts: nobody should lose to their screen's delay. */
export const LATE_MS = 90;
/** Two taps this close together are one swing. */
const ONE_SWING_MS = 140;

export type Swing = 'hit' | 'early' | 'late' | 'same';

/** How long the ball stays up after this many hits. */
export const flightMs = (hits: number): number => Math.max(QUICKEST_MS, Math.round(FIRST_MS * QUICKER ** hits));

/** What a tap does, `elapsed` ms after the ball went up. */
export function judgeSwing(elapsed: number, flight: number): Swing {
  if (elapsed < ONE_SWING_MS) return 'same';
  if (elapsed < flight * IN_REACH) return 'early';
  return elapsed <= flight + LATE_MS ? 'hit' : 'late';
}

/** Between the resting ball and the net. */
const OFF_NET = 7;
const MARGIN = 6;

/**
 * Where things go in the service box. The ball's floor is the net, so the words move up just enough
 * (`lift`) for it to come to rest under them, and on a small court the ball shrinks to fit.
 */
export function keepUpsLayout(box: { width: number; height: number }, words: number): { ball: number; lift: number; floor: number; roof: number } {
  const under = (box.height - words) / 2;
  const ball = Math.round(Math.max(18, Math.min(38, box.width * 0.27, 2 * under - OFF_NET - 2 * MARGIN)));
  const lift = Math.max(0, Math.ceil(ball + OFF_NET + MARGIN - under));
  return { ball, lift, floor: OFF_NET, roof: box.height - ball - OFF_NET - MARGIN };
}
