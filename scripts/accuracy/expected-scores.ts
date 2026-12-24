/**
 * The score the broadcast scoreboard shows after each charted point (input for scoreboard-times.py).
 *
 *   npx tsx scripts/accuracy/expected-scores.ts charting-points.csv <match_id> expected.json
 *
 * Player 1 in the chart is the top row of the scoreboard and served first.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gameDisplay, replay } from '@/domain/scoring';
import { DEFAULT_FORMAT, Point, Side } from '@/domain/types';

const [csv, matchId, out] = process.argv.slice(2);
const rows = readFileSync(csv, 'utf8').split('\n').filter((l) => l.startsWith(`${matchId},`));
const points: Point[] = rows.map((r, i) => ({ id: String(i), winner: (r.trim().split(',').at(-1) === '1' ? 'me' : 'opp') as Side }));
const { history } = replay(DEFAULT_FORMAT, 'me', points);
const shown = (v: string) => (v === 'Ad' ? 'AD' : v === 'Love' ? '0' : v);
const expected = history.map((s) => {
  const done = s.sets.filter((x) => x.winner);
  const cur = s.sets.find((x) => !x.winner);
  const g = gameDisplay(s, DEFAULT_FORMAT);
  const row = (side: Side) => [...done.map((x) => String(x[side])), cur ? String(cur[side]) : '', s.winner ? '' : shown(g[side])].filter(Boolean);
  return { top: row('me'), bot: row('opp') };
});
writeFileSync(out, JSON.stringify(expected));
console.log(`${expected.length} points`);
