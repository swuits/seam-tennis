/**
 * A court seen from above, laid out to fill a box. Widths keep the true proportions of a doubles
 * court; the length stretches to the screen, with the service lines kept in their true place
 * between net and baseline. You are always the near (bottom) player.
 */
import { Side } from './types';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Spot {
  x: number;
  y: number;
}
export interface CourtPlan {
  width: number;
  height: number;
  court: Box;
  /** Singles sidelines, centre line, net, and the two service lines. */
  left: number;
  right: number;
  centre: number;
  net: number;
  farService: number;
  nearService: number;
  /** The painted lines, outside in, with their lengths so they can be drawn on. */
  lines: { d: string; length: number }[];
}

/** Doubles alley: 1.37 m of 10.97 m. */
const ALLEY = 1.37 / 10.97;
/** Service line: 6.40 m of the 11.885 m between net and baseline. */
const SERVICE = 6.4 / 11.885;

export function courtPlan(width: number, height: number, inset: { top: number; bottom: number; side: number }): CourtPlan {
  const court: Box = { x: inset.side, y: inset.top, width: width - inset.side * 2, height: height - inset.top - inset.bottom };
  const right = court.x + court.width;
  const bottom = court.y + court.height;
  const alley = court.width * ALLEY;
  const centre = width / 2;
  const net = court.y + court.height / 2;
  const reach = (court.height / 2) * SERVICE;
  const [l, r, far, near] = [court.x + alley, right - alley, net - reach, net + reach];
  const n = (v: number): string => v.toFixed(1);
  const down = court.height;
  const lines = [
    { d: `M${n(court.x)} ${n(bottom)}V${n(court.y)}H${n(right)}V${n(bottom)}Z`, length: 2 * (court.width + down) },
    { d: `M${n(l)} ${n(bottom)}V${n(court.y)}`, length: down },
    { d: `M${n(r)} ${n(court.y)}V${n(bottom)}`, length: down },
    { d: `M${n(l)} ${n(far)}H${n(r)}`, length: r - l },
    { d: `M${n(r)} ${n(near)}H${n(l)}`, length: r - l },
    { d: `M${n(centre)} ${n(near)}V${n(far)}`, length: near - far },
    { d: `M${n(centre)} ${n(bottom)}v-9`, length: 9 },
    { d: `M${n(centre)} ${n(court.y)}v9`, length: 9 },
  ];
  return { width, height, court, left: l, right: r, centre, net, farService: far, nearService: near, lines };
}

/** Where the next serve comes from: behind the baseline, right of the mark on even points. */
export function serveSpot(plan: CourtPlan, server: Side, pointsPlayed: number, gap: number): Spot {
  const even = pointsPlayed % 2 === 0;
  // Each player's right-hand side; the far player faces you.
  const rightHand = server === 'me' ? even : !even;
  const step = (plan.right - plan.centre) * 0.52;
  return {
    x: plan.centre + (rightHand ? step : -step),
    y: server === 'me' ? plan.court.y + plan.court.height + gap : plan.court.y - gap,
  };
}

/** A steady 0..1 for a whole number, so the same point always lands in the same place. */
export const scatter = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Where the winning shot of point `index` bounces: deep in the loser's half. */
export function landingSpot(plan: CourtPlan, winner: Side, index: number): Spot {
  const margin = 18;
  const x = plan.left + margin + scatter(index) * (plan.right - plan.left - margin * 2);
  const depth = 0.35 + scatter(index + 0.5) * 0.5;
  const half = plan.court.height / 2;
  return { x, y: winner === 'me' ? plan.net - depth * half : plan.net + depth * half };
}
