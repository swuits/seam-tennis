/**
 * Checks per-player shots on a real recording against a hand-checked list of its points.
 *
 *   npx tsx scripts/analytics/check-recording.ts <truth.json> <offset:vision.json>...
 *
 * truth.json holds `match` (points with times), `truth` (per timed point: index, server, near,
 * deuce) and `reference` (shots read off another tracker's overlay: t, mph, serve). Several vision
 * files are joined at their offsets, in seconds; points outside them are skipped.
 */
import { readFileSync } from 'fs';
import { median } from '@/domain/analytics/confidence';
import { matchShots, summariseShots } from '@/domain/analytics/shots';
import { Match, Side, otherSide } from '@/domain/types';
import { VisionResult } from '@/domain/vision';

interface Truth { index: number; server: Side; near: Side; deuce: boolean }
interface Ref { t: number; mph: number; serve: boolean }

const [truthPath, ...parts] = process.argv.slice(2);
const { match, truth, reference } = JSON.parse(readFileSync(truthPath, 'utf8')) as { match: Match; truth: Truth[]; reference: Ref[] };
const loaded = parts.map((p) => {
  const [offset, path] = p.split(':');
  const v = JSON.parse(readFileSync(path, 'utf8')) as VisionResult & { source: { duration?: number } };
  const from = Number(offset);
  const shift = <T extends { t: number }>(xs: readonly T[] = []): T[] => xs.map((x) => ({ ...x, t: x.t + from }));
  return { from, to: from + 299, bounces: shift(v.bounces), shots: shift(v.shots) };
});
const covered = (t: number): boolean => loaded.some((v) => t >= v.from && t <= v.to);
const points = match.points.map((p) => (p.startT !== undefined && covered(p.startT) && covered(p.endT ?? 0) ? p : { ...p, startT: undefined, endT: undefined }));
const r = matchShots({ ...match, points }, { bounces: loaded.flatMap((v) => v.bounces), shots: loaded.flatMap((v) => v.shots) });
console.log(r.quality);

const KMH = 1.609344;
/** The other tracker shows a shot up to this long after it was hit. */
const LABEL_LAG = 0.35;
const count = { points: 0, serves: 0, serveInTime: 0, shots: 0, rightPlayer: 0, unmatched: 0, rally: 0, rallyWithin1: 0, always3: 0, bouncesWithin1: 0 };
const ratios: Record<'serve' | 'rally', number[]> = { serve: [], rally: [] };
truth.forEach((x) => {
  const p = points[x.index];
  if (p.startT === undefined || p.endT === undefined) return;
  const [start, end] = [p.startT, p.endT];
  const refs = reference.filter((s) => s.t > start && s.t < end + 0.3);
  const mine = r.shots.filter((s) => s.pointIndex === x.index);
  count.points += 1;
  const serve = mine.find((s) => s.kind === 'serve');
  if (serve) count.serves += 1;
  if (serve && refs[0]?.serve && serve.t > refs[0].t - LABEL_LAG && serve.t < refs[0].t + 1.2) count.serveInTime += 1;
  if (refs[0]?.serve) {
    mine.forEach((s) => {
      const at = refs.filter((q) => q.t < s.t + LABEL_LAG).length - 1;
      if (at < 0) {
        count.unmatched += 1;
        return;
      }
      count.shots += 1;
      // Players take turns from the latest serve on: after a fault the server hits twice in a row.
      const serveAt = refs.slice(0, at + 1).reduce((last, q, i) => (q.serve ? i : last), 0);
      if (((at - serveAt) % 2 === 0 ? x.server : otherSide(x.server)) === s.by) count.rightPlayer += 1;
      if (s.kmh && (s.kind === 'serve') === refs[at].serve) ratios[s.kind].push(s.kmh / (refs[at].mph * KMH));
    });
    const heard = r.rallyLengths[x.index];
    if (heard) {
      const length = refs.length - refs.reduce((last, q, i) => (q.serve ? i : last), 0); // from the serve that was played
      count.rally += 1;
      if (Math.abs(heard - length) <= 1) count.rallyWithin1 += 1;
      if (Math.abs(3 - length) <= 1) count.always3 += 1;
      if (Math.abs(mine.length - length) <= 1) count.bouncesWithin1 += 1;
    }
  }
});
console.log(count);
const spread = (xs: number[]): string => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? `n ${s.length}, median ${median(s)?.toFixed(2)}, middle 80% ${s[Math.floor(s.length * 0.1)].toFixed(2)}–${s[Math.floor(s.length * 0.9)].toFixed(2)}` : 'none';
};
console.log('speed v the other tracker — serve:', spread(ratios.serve), '| rally:', spread(ratios.rally));
(['me', 'opp'] as const).forEach((side) => console.log(side, summariseShots(r.shots, side)));
