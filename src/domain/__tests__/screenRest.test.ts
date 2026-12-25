import { BLACK_AFTER_MS, DIM_AFTER_MS, planRest } from '../capture/screenRest';

const base = { blackScreen: true, needsRest: false, capturing: true, needsPlayer: false };

test('goes black when chosen, whatever the battery', () => {
  expect(planRest(base)).toEqual({ rest: 'black', afterMs: BLACK_AFTER_MS });
  expect(planRest({ ...base, needsRest: true }).rest).toBe('black');
});

test('is never black unless video is being recorded', () => {
  expect(planRest({ ...base, capturing: false }).rest).toBe('none');
});

test('lights up when the player is needed', () => {
  expect(planRest({ ...base, needsPlayer: true }).rest).toBe('none');
  expect(planRest({ ...base, blackScreen: false, needsRest: true, needsPlayer: true }).rest).toBe('none');
});

test('without the option, only dims a hot or low phone', () => {
  expect(planRest({ ...base, blackScreen: false }).rest).toBe('none');
  expect(planRest({ ...base, blackScreen: false, needsRest: true })).toEqual({ rest: 'dim', afterMs: DIM_AFTER_MS });
});
