/**
 * Short sound effects (Google's Material sounds, see assets/sounds/CREDITS.md).
 *
 * The microphone is often recording while these play, which shapes two choices:
 *  - Players keep the iOS audio session active. By default expo-audio switches it off after each
 *    sound, and the camera's microphone shares that session.
 *  - The audio mode is set once, at launch. Changing it mid-match would take the microphone away.
 */
import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { Sound } from '@/domain/sounds';
import { useAppStore } from '@/store/useAppStore';

/** Each file and how long it rings, in ms. */
const SOUNDS: Record<Sound, { source: number; ms: number }> = {
  pointMe: { source: require('../../assets/sounds/point-me.mp3'), ms: 250 },
  pointOpp: { source: require('../../assets/sounds/point-opp.mp3'), ms: 300 },
  gameMe: { source: require('../../assets/sounds/game-me.mp3'), ms: 1130 },
  gameOpp: { source: require('../../assets/sounds/game-opp.mp3'), ms: 1020 },
  set: { source: require('../../assets/sounds/set.mp3'), ms: 1140 },
  match: { source: require('../../assets/sounds/match.mp3'), ms: 2420 },
  undo: { source: require('../../assets/sounds/undo.mp3'), ms: 390 },
  ask: { source: require('../../assets/sounds/ask.mp3'), ms: 820 },
  newBalls: { source: require('../../assets/sounds/new-balls.mp3'), ms: 3160 },
  fault: { source: require('../../assets/sounds/fault.mp3'), ms: 950 },
  let: { source: require('../../assets/sounds/let.mp3'), ms: 250 },
};
/** Output delay plus the echo off a court's fence. */
const TAIL_MS = 200;

const players = new Map<Sound, AudioPlayer>();
let quietAt = 0;

function player(sound: Sound): AudioPlayer {
  const ready = players.get(sound);
  if (ready) return ready;
  const made = createAudioPlayer(SOUNDS[sound].source, { keepAudioSessionActive: true });
  players.set(sound, made);
  return made;
}

/** Loads every sound so the first one is instant. Leaves music playing, and follows the silent switch until the camera records. */
export async function prepareSounds(): Promise<void> {
  try {
    await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
    (Object.keys(SOUNDS) as Sound[]).forEach(player);
  } catch (e) {
    console.warn('Sounds are unavailable', e); // The app works without them.
  }
}

export function playSound(sound: Sound): void {
  if (!useAppStore.getState().settings.sounds) return;
  try {
    const p = player(sound);
    p.seekTo(0).catch(() => undefined); // Not loaded yet: it starts from the beginning anyway.
    p.play();
    quietAt = Math.max(quietAt, Date.now() + SOUNDS[sound].ms + TAIL_MS);
  } catch (e) {
    console.warn(`Could not play "${sound}"`, e);
  }
}

/** True while a sound rings, so the strike detector doesn't take it for a shot. */
export const isSounding = (): boolean => Date.now() < quietAt;
