/**
 * Reads Match Charting Project files (github.com/JeffSackmann/tennis_MatchChartingProject,
 * CC BY-NC-SA) into Seam's own point format, to check Seam's maths against matches that people
 * charted by hand. The data is never committed or shipped: download it, pass the path.
 */
import { readFileSync } from 'node:fs';
import { Point, PointOutcome, ServeResult, Side } from '@/domain/types';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  return cell || row.length ? [...rows, [...row, cell]] : rows;
}

export type ServeDirection = 'wide' | 'body' | 'T';

export interface ChartedPoint extends Point {
  server: Side;
  direction?: ServeDirection;
  /** False when the charter only noted who won (codes S, R) or a penalty (P, Q). */
  coded: boolean;
}

// A serve is optional lets, a direction digit (4 wide, 5 body, 6 T, 0 unknown), maybe '+'.
const SERVE = /^c*([0-6])?\+?/;
const FAULT = /^c*[0-6]?\+?[nwdxge!]$|^c*V$/;
const DIRECTION: Record<string, ServeDirection> = { 4: 'wide', 5: 'body', 6: 'T' };
/** Shot letters: ground strokes, slices, volleys, smashes, drop shots, lobs, half-volleys, tricks. */
const SHOT = /[fbrsvzopuylmhijktq]/g;

function readPoint(id: string, server: Side, winner: Side, rawFirst: string, rawSecond: string): ChartedPoint {
  // ';' marks a net cord: it says nothing about how the shot ended.
  const first = rawFirst.replaceAll(';', '');
  const second = rawSecond.replaceAll(';', '');
  const firstIn = !FAULT.test(first);
  const double = !firstIn && FAULT.test(second);
  const code = firstIn ? first : second;
  const m = SERVE.exec(code);
  const serve: ServeResult = double ? 'double' : firstIn ? 'first' : 'second';
  const rallyShots = (code.slice(m?.[0].length ?? 0).match(SHOT) ?? []).length;
  const end = code[code.length - 1];
  const isError = end === '#' || end === '@';
  let outcome: PointOutcome | undefined;
  if (double) outcome = 'doubleFault';
  else if (rallyShots === 0 && end === '*') outcome = 'ace';
  else if (rallyShots === 0 && end === '#') outcome = 'serviceWinner';
  else if (end === '*') outcome = 'winner';
  else if (end === '#') outcome = 'forcedError';
  else if (end === '@') outcome = 'unforcedError';
  return {
    id,
    server,
    winner,
    coded: !/^[SRPQ]?$/.test(first) && !/^[SRPQ]$/.test(second),
    serve,
    outcome,
    // Convention shared with the charts: the serve counts, a shot that misses does not.
    rallyLength: double ? 0 : 1 + rallyShots - (isError && rallyShots > 0 ? 1 : 0),
    direction: DIRECTION[m?.[1] ?? ''],
  };
}

/** Every charted match in a points file, by match id. Player 1 is "me". */
export function loadCharts(path: string): Map<string, ChartedPoint[]> {
  const rows = parseCsv(readFileSync(path, 'utf8'));
  const col = Object.fromEntries(rows[0].map((name, i) => [name, i]));
  const out = new Map<string, ChartedPoint[]>();
  rows.slice(1).forEach((r) => {
    if (r.length < rows[0].length) return;
    const id = r[col.match_id];
    const list = out.get(id) ?? [];
    list.push(readPoint(`p${list.length}`, r[col.Svr] === '1' ? 'me' : 'opp', r[col.PtWinner] === '1' ? 'me' : 'opp', r[col['1st']], r[col['2nd']]));
    out.set(id, list);
  });
  return out;
}
