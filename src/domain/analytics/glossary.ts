/**
 * What every number means, how it is worked out and how far to trust it: one entry per metric,
 * shown behind the "?" next to it. If a metric isn't in here, it shouldn't be on screen.
 */
export type MetricId =
  | 'pointsWon'
  | 'aces'
  | 'doubleFaults'
  | 'firstServeIn'
  | 'firstServeWon'
  | 'secondServeWon'
  | 'servePointsWon'
  | 'returnPointsWon'
  | 'breakPoints'
  | 'winners'
  | 'unforcedErrors'
  | 'forcedErrors'
  | 'streak'
  | 'momentum'
  | 'rallyLength'
  | 'lostPoints'
  | 'clutch'
  | 'halves'
  | 'serveSpeed'
  | 'shotSpeed'
  | 'depth'
  | 'misses'
  | 'serveDirection'
  | 'trend'
  | 'rating';

export interface MetricInfo {
  name: string;
  /** What it tells you. */
  what: string;
  /** How Seam works it out. */
  how: string;
}

const TAGGED = 'Shown only when at least 80% of your service points say which serve was played. Points Seam scored from video don’t count as saying so.';
const VIDEO = 'Measured from video. Shown only when Seam is sure which player is at which end; shots it can’t place are left out.';

export const GLOSSARY: Record<MetricId, MetricInfo> = {
  pointsWon: { name: 'Points won', what: 'All points won. The player with more usually wins the match, but not always.', how: 'Counted from the point list.' },
  aces: { name: 'Aces', what: 'Serves that land in and are not touched.', how: 'Counted from tagged points. Only the server can hit one.' },
  doubleFaults: { name: 'Double faults', what: 'Both serves missed, so the point is lost.', how: 'Counted from tagged points. They also count as second-serve points lost.' },
  firstServeIn: { name: '1st serve in', what: 'How often your first serve starts the point.', how: `First serves in, divided by service points. ${TAGGED}` },
  firstServeWon: { name: '1st serve points won', what: 'How well you do when the first serve lands.', how: `Points won, of points where the first serve was in. ${TAGGED}` },
  secondServeWon: { name: '2nd serve points won', what: 'How well you hold up when the first serve misses.', how: `Points won, of points that went to a second serve. Double faults count as lost, except in takeaways, which only compare second serves that landed in. ${TAGGED}` },
  servePointsWon: { name: 'Points won serving', what: 'How strong your service games are overall.', how: 'Points won, of all points you served. Needs no tags.' },
  returnPointsWon: { name: 'Points won returning', what: 'How much pressure you put on their serve.', how: 'Points won, of all points they served.' },
  breakPoints: { name: 'Break points won', what: 'Chances to win a game on their serve, and how many you took.', how: 'Worked out from the score. Tiebreaks have no break points.' },
  winners: { name: 'Winners', what: 'Shots they couldn’t reach.', how: 'Counted from tagged points. Aces are counted separately.' },
  unforcedErrors: { name: 'Unforced errors', what: 'Misses when you had time and a playable ball.', how: 'Counted from tagged points; it is a judgement call. As a share of points lost, it is shown when at least 80% of lost points say how they ended. Double faults are counted separately.' },
  forcedErrors: { name: 'Forced errors', what: 'Misses caused by a good shot from the other side.', how: 'Counted from tagged points; it is a judgement call.' },
  streak: { name: 'Longest point streak', what: 'Most points won in a row.', how: 'Counted from the point list.' },
  momentum: { name: 'Momentum', what: 'Who was ahead on points as the match went on.', how: 'Your points minus theirs after every point. Dotted lines mark the end of a set.' },
  rallyLength: { name: 'Rally length', what: 'Whether you do better in quick points or long ones.', how: 'Every shot counts, including the serve. Lengths Seam hears on a recording are estimates: in our one phone test about two in three were within a shot. Seam gives no advice based on them.' },
  lostPoints: { name: 'How points were lost', what: 'Whether you were beaten or gave points away.', how: 'From tagged points. “Missed” is an error Seam saw on video, where nobody judged whether it was forced.' },
  clutch: { name: 'Clutch index', what: 'Whether you play big points better or worse than the rest. +5 means five more won per hundred than expected.', how: 'Big points are break points, deuces, tiebreaks, and set and match points. They are compared with your other points, allowing for who served. Most single-match gaps are luck, and Seam says so.' },
  halves: { name: 'First and second half', what: 'Whether your level held up.', how: 'Points won in each half of the match, for matches of 40 points or more.' },
  serveSpeed: { name: 'Serve speed', what: 'Average speed from racket to bounce.', how: `Distance divided by time. A radar gun reads the speed off the racket, which is about 20% higher, so don’t compare the two. Single serves can be misread by a third, so Seam shows the middle of at least eight and no “fastest”. ${VIDEO}` },
  shotSpeed: { name: 'Rally speed', what: 'Average speed of your rally balls, from racket to bounce.', how: `Distance divided by time; impossible values are dropped. ${VIDEO}` },
  depth: { name: 'Depth', what: 'How often your rally balls push them back.', how: `“Deep” means past the halfway mark between the service line and the baseline. ${VIDEO}` },
  misses: { name: 'Where you miss', what: 'Whether your misses go long or wide.', how: `Rally balls that landed out. Balls into the net aren’t included. ${VIDEO}` },
  serveDirection: { name: 'Serve direction', what: 'Where your serves go, and how easy they are to predict.', how: `The box is split into thirds: wide, body and T. Only serves that landed in count. ${VIDEO}` },
  trend: { name: 'Trends', what: 'Whether a number is really moving.', how: 'Your latest matches (up to five) against the ones before. Seam measures how much you normally vary from match to match, and only calls a change real when it stands out from that. Imported videos are left out, because Seam doesn’t know when they were played.' },
  rating: { name: 'Seam rating', what: 'Your level, from your results in Seam.', how: 'An Elo rating based on the share of games you win against each opponent’s rating. Everyone starts at 1,500, so it only compares players inside your own Seam.' },
};
