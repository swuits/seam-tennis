/**
 * Takeaways: what the numbers say, how sure Seam is, and what to practise.
 *
 * Rules of the house:
 *   - You are compared with yourself, your own goals and the player across the net, never with
 *     professionals.
 *   - Every takeaway shows its counts.
 *   - "Clear" means a gap this size would come from luck about once in 80 tries. "Worth
 *     watching" is weaker and says so. Anything less is not mentioned.
 */
import { clutchFrom } from '../clutch';
import { Ratio } from '../stats';
import { rateDifferenceZ, sumRatios } from './confidence';
import { allCourts, Court, Evidence, isReliable } from './evidence';
import { MetricId } from './glossary';
import { ServeDirection } from './shots';

export const Z_CLEAR = 2.5;
export const Z_WATCH = 1.645;

export interface Insight {
  id: string;
  kind: 'focus' | 'strength';
  strength: 'clear' | 'watch';
  title: string;
  /** The evidence, in a sentence, with counts. */
  detail: string;
  /** What to do about it. */
  advice: string;
  /** Names of drill templates (see practice.ts). */
  drills: string[];
  metric: MetricId;
  z: number;
}

export interface InsightOptions {
  /** Target first-serve percentage, 0..1. */
  firstServeGoal: number;
  /** "Alex", or "your opponents" for several matches. */
  opponent: string;
  /** Smallest z worth mentioning; only the accuracy check changes it. */
  minZ?: number;
}

/** Fewest observations on each side of a comparison. */
const MIN_N = 10;

const percent = (r: Ratio): string => `${Math.round((100 * r.made) / r.total)}%`;
const counted = (r: Ratio): string => `${percent(r)} (${r.made} of ${r.total})`;
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

type Draft = Omit<Insight, 'strength' | 'z'>;

function graded(z: number | null, draft: () => Draft): Insight[] {
  if (z === null) return [];
  return [{ ...draft(), z: Math.abs(z), strength: Math.abs(z) >= Z_CLEAR ? 'clear' : 'watch' }];
}

/** z of a rate against a fixed target. */
const againstTarget = (r: Ratio, target: number): number | null =>
  r.total < MIN_N || target <= 0 || target >= 1 ? null : (r.made / r.total - target) / Math.sqrt((target * (1 - target)) / r.total);

const between = (a: Ratio, b: Ratio): number | null => (a.total < MIN_N || b.total < MIN_N ? null : rateDifferenceZ(a, b));

const COURT_NAME: Record<Court, string> = { deuce: 'deuce', ad: 'ad' };
const FIRST_SERVE_DRILL: Record<Court, string> = { deuce: 'First serves — deuce side', ad: 'First serves — ad side' };
const SECOND_SERVE_DRILL = 'Second serves (kick)';
/** The share of second serves that should land, as in the second-serve drill. */
export const SECOND_IN_TARGET = 0.9;

type Rule = (e: Evidence, o: InsightOptions) => Insight[];

const firstServe: Rule = ({ me }, { firstServeGoal }) => {
  const all = allCourts(me.firstIn);
  const z = againstTarget(all, firstServeGoal);
  const goal = `${Math.round(firstServeGoal * 100)}%`;
  const weaker: Court = me.firstIn.ad.total && (!me.firstIn.deuce.total || me.firstIn.ad.made / me.firstIn.ad.total < me.firstIn.deuce.made / me.firstIn.deuce.total) ? 'ad' : 'deuce';
  return graded(z, () =>
    (z as number) < 0
      ? { id: 'first-serve', kind: 'focus', title: 'Get more first serves in', detail: `${counted(all)} landed in. Your goal is ${goal}.`, advice: `Take a little pace off and aim over the middle of the net. Start with the ${COURT_NAME[weaker]} side, your lower one.`, drills: [FIRST_SERVE_DRILL[weaker]], metric: 'firstServeIn' }
      : { id: 'first-serve', kind: 'strength', title: 'Your first serve is landing', detail: `${counted(all)} landed in, above your ${goal} goal.`, advice: 'You have room to aim closer to the lines or add pace.', drills: ['Serve out wide', 'Serve down the T'], metric: 'firstServeIn' },
  );
};

const serveSides: Rule = ({ me }) => {
  const { deuce, ad } = me.serveWon;
  const z = between(deuce, ad);
  const weak: Court = (z ?? 0) > 0 ? 'ad' : 'deuce';
  const strong: Court = weak === 'ad' ? 'deuce' : 'ad';
  return graded(z, () => ({
    id: 'serve-side',
    kind: 'focus',
    title: `Serving is harder for you on the ${COURT_NAME[weak]} side`,
    detail: `You won ${counted(me.serveWon[weak])} serving there, against ${counted(me.serveWon[strong])} on the ${COURT_NAME[strong]} side.`,
    advice: 'Pick one reliable serve and one first shot for that side, and practise them as a pair.',
    drills: [FIRST_SERVE_DRILL[weak]],
    metric: 'servePointsWon',
  }));
};

const secondServeIn: Rule = ({ me }) => {
  const z = againstTarget(me.secondIn, SECOND_IN_TARGET);
  if (z === null || z > 0) return [];
  const faults = me.secondIn.total - me.secondIn.made;
  return graded(z, () => ({
    id: 'double-faults',
    kind: 'focus',
    title: 'Double faults are giving points away',
    detail: `${faults} of your ${me.secondIn.total} second serves missed. Aim for one in ten or fewer.`,
    advice: 'Swing as fast as on a first serve but brush up for spin, with a metre of clearance over the net.',
    drills: [SECOND_SERVE_DRILL],
    metric: 'doubleFaults',
  }));
};

const secondServeWon: Rule = ({ me, opp }, { opponent }) => {
  // Only serves that landed in: double faults have their own takeaway and nobody attacked them.
  const landed = (s: Evidence['me']): Ratio => ({ made: s.secondWon.made, total: s.secondIn.made });
  const [mine, theirs] = [landed(me), landed(opp)];
  const z = between(mine, theirs);
  return graded(z, () => ({
    id: 'second-serve',
    ...((z as number) < 0
      ? { kind: 'focus' as const, title: 'Your second serve is being attacked', advice: 'Aim deeper and at the weaker wing, and be ready for the return before it comes.', drills: [SECOND_SERVE_DRILL] }
      : { kind: 'strength' as const, title: 'You win the second-serve battle', advice: 'Keep stepping in on their second serve.', drills: ['Returns deep'] }),
    detail: `When your second serve landed in, you won ${counted(mine)}; ${opponent} won ${counted(theirs)}.`,
    metric: 'secondServeWon',
  }));
};

/** Only from lengths a person counted: estimates from sound were worse than guessing on a broadcast (docs/ANALYTICS-ACCURACY.md). */
const rallies: Rule = ({ me, rallyEstimated }) => {
  if (rallyEstimated > 0) return [];
  const long = sumRatios([me.rally.medium, me.rally.long]);
  const z = between(me.rally.short, long);
  return graded(z, () => ({
    id: 'rally-length',
    detail: `You won ${counted(me.rally.short)} of points of up to 4 shots, and ${counted(long)} of longer ones.`,
    metric: 'rallyLength',
    ...((z as number) > 0
      ? { kind: 'focus' as const, title: 'Longer rallies go against you', advice: 'Play high and cross-court until you get a short ball, and use your serve to keep points short.', drills: ['Rally to 20', 'Cross-court forehands'] }
      : { kind: 'strength' as const, title: 'You win the long rallies', advice: 'Make them play one more ball. Quick points are where you lose ground, so put serves and returns in play.', drills: ['Returns deep'] }),
  }));
};

const unforced: Rule = ({ me, opp }, { opponent, minZ }) => {
  const z = between(me.unforcedShare, opp.unforcedShare);
  // Weaker gaps held in unseen matches no more often than a coin flip (9 of 20), so they stay unsaid.
  if (z !== null && Math.abs(z) < (minZ ?? Z_CLEAR)) return [];
  return graded(z, () => ({
    id: 'unforced',
    detail: `${counted(me.unforcedShare)} of the points you lost were unforced errors, against ${counted(opp.unforcedShare)} for ${opponent}.`,
    metric: 'unforcedErrors',
    ...((z as number) > 0
      ? { kind: 'focus' as const, title: 'You are beating yourself', advice: 'Give the ball more height and aim a metre inside the lines until you are clearly on top of the point.', drills: ['Cross-court forehands', 'Cross-court backhands'] }
      : { kind: 'strength' as const, title: 'You make them earn it', advice: 'Few free points is a good base. You can afford to attack a few more short balls.', drills: ['Approach + volley'] }),
  }));
};

const fading: Rule = ({ me, matches }) => {
  const z = between(me.early, me.late);
  const when = matches > 1 ? 'of your matches' : 'of the match';
  return graded(z, () => ({
    id: 'halves',
    detail: `You won ${counted(me.early)} of points in the first half ${when} and ${counted(me.late)} in the second.`,
    metric: 'halves',
    ...((z as number) > 0
      ? { kind: 'focus' as const, title: 'Your level drops in the second half', advice: 'Take your full time between points, drink at every changeover, and finish practice with rallies when you are tired.', drills: ['Rally to 20'] }
      : { kind: 'strength' as const, title: 'You finish stronger than you start', advice: 'Try a longer warm-up so that level arrives in the first few games.', drills: [] }),
  }));
};

const pressure: Rule = ({ pressure: split }, { minZ }) => {
  const { clutchIndex, verdict, z } = clutchFrom(split);
  // Never say more than the clutch card on the same screen does.
  if (minZ === undefined && verdict !== 'rises' && verdict !== 'fades') return [];
  const big = sumRatios([split.serve.pressure, split.receive.pressure]);
  return graded(clutchIndex === null ? null : z, () => ({
    id: 'pressure',
    detail: `You won ${counted(big)} of big points, ${Math.abs(clutchIndex as number)} points ${(clutchIndex as number) < 0 ? 'fewer' : 'more'} per hundred than your other points predict.`,
    metric: 'clutch',
    ...((z as number) < 0
      ? { kind: 'focus' as const, title: 'Big points are slipping away', advice: 'Use the same routine before every point, and choose your target before you serve or return.', drills: ['Pressure games'] }
      : { kind: 'strength' as const, title: 'You raise your level on big points', advice: 'Trust it: play your normal patterns when it is tight.', drills: [] }),
  }));
};

const depth: Rule = ({ me, opp }, { opponent }) => {
  const z = between(me.deep, opp.deep);
  return graded(z, () => ({
    id: 'depth',
    detail: `${counted(me.deep)} of your rally balls landed deep, against ${counted(opp.deep)} for ${opponent}.`,
    metric: 'depth',
    ...((z as number) < 0
      ? { kind: 'focus' as const, title: 'Your rally balls land short', advice: 'Aim higher over the net, not harder. Height is what gives you depth.', drills: ['Cross-court forehands', 'Returns deep'] }
      : { kind: 'strength' as const, title: 'You keep them behind the baseline', advice: 'Look for the short reply and move in on it.', drills: ['Approach + volley'] }),
  }));
};

const misses: Rule = ({ me }) => {
  const z = againstTarget(me.missedLong, 0.5);
  const long = (z ?? 0) > 0;
  return graded(z, () => ({
    id: 'misses',
    kind: 'focus',
    title: long ? 'When you miss, you miss long' : 'When you miss, you miss wide',
    detail: `Of ${me.missedLong.total} rally balls that landed out, ${me.missedLong.made} went long and ${me.missedLong.total - me.missedLong.made} went wide.`,
    advice: long ? 'Add topspin rather than taking pace off.' : 'Aim a metre further inside the sideline, and go cross-court when you are stretched.',
    drills: long ? ['Cross-court forehands'] : ['Down the line'],
    metric: 'misses',
  }));
};

const DIRECTION_NAME: Record<ServeDirection, string> = { wide: 'out wide', body: 'at the body', T: 'down the T' };

const servePattern: Rule = ({ me }) =>
  (['deuce', 'ad'] as const).flatMap((court) => {
    const counts = me.serveDirection[court];
    const total = counts.wide + counts.body + counts.T;
    const [top, n] = (Object.entries(counts) as [ServeDirection, number][]).reduce((a, b) => (b[1] > a[1] ? b : a));
    // Compared with a coin flip between "there" and "anywhere else": more than half is a habit.
    const z = againstTarget({ made: n, total }, 0.5);
    if (z === null || z < 0) return [];
    return graded(z, () => ({
      id: `serve-pattern-${court}`,
      kind: 'focus',
      title: `Your ${COURT_NAME[court]}-side serve is easy to read`,
      detail: `${n} of ${total} serves that landed in on the ${COURT_NAME[court]} side went ${DIRECTION_NAME[top]}.`,
      advice: 'Mix in a second target early in the match so they cannot lean one way.',
      drills: [top === 'T' ? 'Serve out wide' : 'Serve down the T'],
      metric: 'serveDirection',
    }));
  });

const RULES: Rule[] = [firstServe, secondServeIn, serveSides, secondServeWon, unforced, rallies, pressure, depth, misses, servePattern, fading];

/** Takeaways, surest first. Empty when the score itself still needs checking. */
export function findInsights(e: Evidence, options: InsightOptions): Insight[] {
  if (!isReliable(e)) return [];
  const { minZ = Z_WATCH } = options;
  return RULES.flatMap((rule) => rule(e, options))
    .filter((i) => i.z >= minZ)
    .map((i) => ({ ...i, detail: capital(i.detail) }))
    .sort((a, b) => b.z - a.z);
}

/** Drills for the things to work on, surest first, without repeats. */
export const suggestedDrills = (insights: readonly Insight[], limit = 3): { drill: string; because: Insight }[] =>
  insights
    .filter((i) => i.kind === 'focus')
    .flatMap((because) => because.drills.map((drill) => ({ drill, because })))
    .filter((x, i, all) => all.findIndex((y) => y.drill === x.drill) === i)
    .slice(0, limit);
