/** Which sound follows a point. Rising for you, falling for them, so you can tell without looking. */
import { ScoreState } from './scoring';

export type Sound = 'pointMe' | 'pointOpp' | 'gameMe' | 'gameOpp' | 'set' | 'match' | 'undo' | 'ask' | 'newBalls' | 'fault' | 'let';

export function pointSound(state: Pick<ScoreState, 'lastEvent' | 'lastEventWinner'>): Sound {
  const mine = state.lastEventWinner !== 'opp';
  // The celebrations are for your sets and matches; theirs end on the falling game sound.
  if (state.lastEvent === 'match' && mine) return 'match';
  if (state.lastEvent === 'set' && mine) return 'set';
  if (state.lastEvent === 'point' || state.lastEvent === 'start') return mine ? 'pointMe' : 'pointOpp';
  return mine ? 'gameMe' : 'gameOpp';
}
