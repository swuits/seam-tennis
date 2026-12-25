import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { pointSound } from '@/domain/sounds';
import { isSounding, playSound, prepareSounds } from '@/lib/sounds';
import { useAppStore } from '@/store/useAppStore';

const mockPlayer = { play: jest.fn(), seekTo: jest.fn(() => Promise.resolve()) };
jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(() => mockPlayer),
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
}));

/** Each test starts a minute later, after the last one's sounds have died away. */
let clock = Date.now();
beforeEach(() => {
  clock += 60_000;
  jest.useFakeTimers({ now: clock });
  mockPlayer.play.mockReset();
  useAppStore.getState().setSettings({ sounds: true });
});
afterEach(() => jest.useRealTimers());

describe('pointSound', () => {
  test('rises for me and falls for the opponent', () => {
    expect(pointSound({ lastEvent: 'point', lastEventWinner: 'me' })).toBe('pointMe');
    expect(pointSound({ lastEvent: 'point', lastEventWinner: 'opp' })).toBe('pointOpp');
    expect(pointSound({ lastEvent: 'game', lastEventWinner: 'me' })).toBe('gameMe');
    expect(pointSound({ lastEvent: 'game', lastEventWinner: 'opp' })).toBe('gameOpp');
  });

  test('only celebrates my sets and matches', () => {
    expect(pointSound({ lastEvent: 'set', lastEventWinner: 'me' })).toBe('set');
    expect(pointSound({ lastEvent: 'match', lastEventWinner: 'me' })).toBe('match');
    expect(pointSound({ lastEvent: 'set', lastEventWinner: 'opp' })).toBe('gameOpp');
    expect(pointSound({ lastEvent: 'match', lastEventWinner: 'opp' })).toBe('gameOpp');
  });
});

describe('playSound', () => {
  test('loads every sound once, and never lets go of the shared audio session', async () => {
    await prepareSounds();
    const made = (createAudioPlayer as jest.Mock).mock.calls;
    expect(made).toHaveLength(11);
    made.forEach(([, options]) => expect(options).toEqual({ keepAudioSessionActive: true }));
    expect(setAudioModeAsync).toHaveBeenCalledWith({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
    playSound('pointMe');
    expect(createAudioPlayer).toHaveBeenCalledTimes(11);
    expect(setAudioModeAsync).toHaveBeenCalledTimes(1);
  });

  test('the strike detector is told to ignore a sound while it rings', () => {
    expect(isSounding()).toBe(false);
    playSound('pointMe');
    expect(isSounding()).toBe(true);
    jest.advanceTimersByTime(500);
    expect(isSounding()).toBe(false);
  });

  test('stays silent when turned off', () => {
    useAppStore.getState().setSettings({ sounds: false });
    playSound('match');
    expect(mockPlayer.play).not.toHaveBeenCalled();
    expect(isSounding()).toBe(false);
  });

  test('a sound that fails never breaks scoring', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockPlayer.play.mockImplementation(() => {
      throw new Error('no audio');
    });
    expect(() => playSound('set')).not.toThrow();
    (setAudioModeAsync as jest.Mock).mockRejectedValueOnce(new Error('no audio'));
    await expect(prepareSounds()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
