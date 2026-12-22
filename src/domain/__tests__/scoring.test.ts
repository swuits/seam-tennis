import {
  applyPoint,
  currentServer,
  gameDisplay,
  initialState,
  replay,
  scoreLine,
  setLabel,
  ScoreState,
} from '../scoring';
import { DEFAULT_FORMAT, MatchFormat, Point, Side } from '../types';

const pts = (seq: string): Point[] =>
  seq.split('').map((c, i) => ({ id: String(i), winner: (c === 'm' ? 'me' : 'opp') as Side }));

const run = (format: MatchFormat, seq: string, first: Side = 'me'): ScoreState =>
  replay(format, first, pts(seq)).state;

const holdGame = (s: 'm' | 'o'): string => s.repeat(4);

describe('game scoring', () => {
  test('counts 15, 30, 40 and wins the game at four points', () => {
    const s1 = run(DEFAULT_FORMAT, 'm');
    expect(gameDisplay(s1, DEFAULT_FORMAT)).toEqual({ me: '15', opp: '0', call: '' });
    const s3 = run(DEFAULT_FORMAT, 'mmm');
    expect(gameDisplay(s3, DEFAULT_FORMAT).me).toBe('40');
    const s4 = run(DEFAULT_FORMAT, 'mmmm');
    expect(s4.sets[0]).toMatchObject({ me: 1, opp: 0 });
    expect(s4.lastEvent).toBe('game');
  });

  test('deuce and advantage need a two-point lead', () => {
    const deuce = run(DEFAULT_FORMAT, 'mmmooo');
    expect(gameDisplay(deuce, DEFAULT_FORMAT)).toEqual({ me: '40', opp: '40', call: 'Deuce' });
    const ad = run(DEFAULT_FORMAT, 'mmmooom');
    expect(gameDisplay(ad, DEFAULT_FORMAT)).toEqual({ me: 'Ad', opp: '40', call: 'Advantage' });
    const back = run(DEFAULT_FORMAT, 'mmmooomo');
    expect(gameDisplay(back, DEFAULT_FORMAT).call).toBe('Deuce');
    const adOpp = run(DEFAULT_FORMAT, 'mmmooomoo');
    expect(gameDisplay(adOpp, DEFAULT_FORMAT)).toEqual({ me: '40', opp: 'Ad', call: 'Advantage' });
    const won = run(DEFAULT_FORMAT, 'mmmooomoooo'.slice(0, 10));
    expect(won.sets[0].opp).toBe(1);
  });

  test('no-ad scoring decides the game on the point at deuce', () => {
    const f = { ...DEFAULT_FORMAT, noAd: true };
    expect(gameDisplay(run(f, 'mmmooo'), f).call).toBe('Deciding point');
    expect(run(f, 'mmmoooo').sets[0].opp).toBe(1);
  });

  test('serve alternates every game', () => {
    const s = run(DEFAULT_FORMAT, holdGame('m'));
    expect(currentServer(s)).toBe('opp');
    expect(currentServer(run(DEFAULT_FORMAT, holdGame('m') + holdGame('o')))).toBe('me');
  });

  test('extra points after the match is over are ignored', () => {
    const f: MatchFormat = { ...DEFAULT_FORMAT, bestOf: 1 };
    const done = run(f, holdGame('m').repeat(6));
    expect(done.winner).toBe('me');
    expect(applyPoint(done, f, 'opp')).toBe(done);
  });
});

describe('sets and tiebreaks', () => {
  const sixAll = (holdGame('m') + holdGame('o')).repeat(6);

  test('6-4 wins a set; 6-5 does not', () => {
    const s = run(DEFAULT_FORMAT, holdGame('m').repeat(6));
    expect(s.sets[0]).toMatchObject({ me: 6, opp: 0, winner: 'me' });
    expect(s.setsWon.me).toBe(1);
    const sixFive = run(DEFAULT_FORMAT, (holdGame('m') + holdGame('o')).repeat(5) + holdGame('m'));
    expect(sixFive.sets[0].winner).toBeUndefined();
  });

  test('6-6 starts a tiebreak with the correct server rotation', () => {
    const s = run(DEFAULT_FORMAT, sixAll);
    expect(s.inTiebreak).toBe(true);
    // 12 games played, I served first so I serve game 13 / first tiebreak point.
    const order: Side[] = [];
    let st = s;
    for (let i = 0; i < 6; i++) {
      order.push(currentServer(st));
      st = applyPoint(st, DEFAULT_FORMAT, i % 2 === 0 ? 'me' : 'opp');
    }
    expect(order).toEqual(['me', 'opp', 'opp', 'me', 'me', 'opp']);
    expect(st.changeEnds).toBe(true); // after 6 tiebreak points
  });

  test('tiebreak goes to 7 by two and the receiver of the first tiebreak point serves next set', () => {
    const s = run(DEFAULT_FORMAT, sixAll + 'mmmmmmm');
    expect(s.sets[0]).toMatchObject({ me: 7, opp: 6, winner: 'me', tiebreak: { me: 7, opp: 0 } });
    expect(setLabel(s.sets[0])).toBe('7-6(0)');
    expect(currentServer(s)).toBe('opp');
    expect(s.inTiebreak).toBe(false);
    const extended = run(DEFAULT_FORMAT, sixAll + 'mmmmmmoooooo' + 'mm');
    expect(extended.sets[0].tiebreak).toEqual({ me: 8, opp: 6 });
  });

  test('final-set match tiebreak to 10 replaces the third set', () => {
    const f: MatchFormat = { ...DEFAULT_FORMAT, finalSet: 'matchTiebreak' };
    const setAll = holdGame('m').repeat(6) + holdGame('o').repeat(6);
    const s = run(f, setAll);
    expect(s.inTiebreak).toBe(true);
    expect(s.sets[2].isMatchTiebreak).toBe(true);
    const done = run(f, setAll + 'm'.repeat(10));
    expect(done.winner).toBe('me');
    expect(setLabel(done.sets[2])).toBe('[10-0]');
    expect(scoreLine(done)).toBe('6-0 0-6 [10-0]');
  });

  test('advantage final set has no tiebreak at 6-6', () => {
    const f: MatchFormat = { ...DEFAULT_FORMAT, bestOf: 1, finalSet: 'advantage' };
    const s = run(f, sixAll);
    expect(s.inTiebreak).toBe(false);
    const won = run(f, sixAll + holdGame('m') + holdGame('m'));
    expect(won.winner).toBe('me');
    expect(won.sets[0]).toMatchObject({ me: 8, opp: 6 });
  });

  test('best of five needs three sets', () => {
    const f: MatchFormat = { ...DEFAULT_FORMAT, bestOf: 5 };
    const set = holdGame('m').repeat(6);
    expect(run(f, set.repeat(2)).winner).toBeUndefined();
    expect(run(f, set.repeat(3)).winner).toBe('me');
  });

  test('short sets to four games', () => {
    const f: MatchFormat = { ...DEFAULT_FORMAT, gamesPerSet: 4 };
    expect(run(f, holdGame('m').repeat(4)).sets[0].winner).toBe('me');
  });

  test('match tiebreak as the first set when best of one is not used', () => {
    const f: MatchFormat = { ...DEFAULT_FORMAT, bestOf: 1, finalSet: 'matchTiebreak' };
    expect(initialState(f, 'me').inTiebreak).toBe(false);
  });
});

describe('point context', () => {
  test('flags break points for the receiver', () => {
    // I serve; opponent leads 0-40.
    const { contexts } = replay(DEFAULT_FORMAT, 'me', pts('ooo' + 'o'));
    expect(contexts[3].isBreakPoint).toBe(true);
    expect(contexts[0].isBreakPoint).toBe(false);
    expect(contexts[3].event).toBe('game');
  });

  test('flags set and match points', () => {
    const f: MatchFormat = { ...DEFAULT_FORMAT, bestOf: 1 };
    const { contexts } = replay(f, 'me', pts(holdGame('m').repeat(5) + 'mmmm'));
    const last = contexts[contexts.length - 1];
    expect(last.setPointFor).toBe('me');
    expect(last.matchPointFor).toBe('me');
    expect(contexts[0].matchPointFor).toBeUndefined();
  });

  test('score line before each point', () => {
    const { contexts } = replay(DEFAULT_FORMAT, 'me', pts('mmmmm'));
    expect(contexts[0].scoreBefore).toBe('0-0');
    expect(contexts[4].scoreBefore).toBe('1-0');
  });
});

describe('scoreLine', () => {
  test('shows sets, games and points', () => {
    expect(scoreLine(run(DEFAULT_FORMAT, 'mo'))).toBe('15-15');
    expect(scoreLine(run(DEFAULT_FORMAT, holdGame('m') + 'mm'))).toBe('1-0 30-0');
    const tb = run(DEFAULT_FORMAT, (holdGame('m') + holdGame('o')).repeat(6) + 'mo');
    expect(scoreLine(tb)).toBe('6-6 (1-1)');
  });
});
