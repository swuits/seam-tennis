/**
 * Keep-ups: a small game in the service box. Tap to throw the ball up, then tap each time it drops.
 * The first tap waits for your finger to lift, so scrolling past doesn't start a game; hits count
 * the moment you touch.
 */
import { useEffect, useRef, useState } from 'react';
import { FocusEvent, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import { SeamMark } from '@/components/brand/SeamMark';
import { Rise } from '@/components/ui/Motion';
import { Box, scatter } from '@/domain/courtPlan';
import { fitSize } from '@/domain/letters';
import { flightMs, judgeSwing, keepUpsLayout, LATE_MS } from '@/domain/keepUps';
import { announceScore, buzz } from '@/lib/feedback';
import { launchDelay } from '@/lib/launchClock';
import { playSound } from '@/lib/sounds';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

const EDGE = 14;
export const NOTE_LINE = 20;
/** How long the result stays before the box shows your best again. */
const RESULT_MS = 2200;

/** The game is the motion, so it plays with Reduce Motion on too: it only starts when you tap. */
const move = (to: number, duration: number, easing = Easing.linear) => withTiming(to, { duration, easing, reduceMotion: ReduceMotion.Never });
const rise = Easing.out(Easing.quad);
const drop = Easing.in(Easing.quad);

/** Only the keyboard needs an outline: a click already knows where it is. */
const byKeyboard = (e: FocusEvent): boolean => Platform.OS === 'web' && (e.target as unknown as Element).matches(':focus-visible');

type Phase = 'ready' | 'playing' | 'over' | 'record';

export function KeepUps({ box, size: largest, index }: { box: Box; size: number; index: number }) {
  const t = useTheme();
  const best = useAppStore((s) => s.settings.keepUpsBest);
  const [phase, setPhase] = useState<Phase>('ready');
  const [hits, setHits] = useState(0);
  const [focused, setFocused] = useState(false);
  const flight = useRef({ at: 0, ms: 0, hits: 0, up: false, missed: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The touch already counted when it landed: ignore the press it ends in. */
  const counted = useRef(false);

  const height = useSharedValue(0);
  const across = useSharedValue(1);
  const turn = useSharedValue(0);
  const line = Math.round(largest * 1.14);
  const { ball: size, lift, floor, roof } = keepUpsLayout(box, line + NOTE_LINE);
  const showing = phase === 'ready' ? (best ?? 0) : hits;
  // It stays in the right half, and the count makes room for it.
  const figure = Math.floor(fitSize(String(showing), 'SeamScore', box.width - 2 * EDGE - size - 6, largest));
  const span = Math.max(0, box.width / 2 - size - EDGE);
  const ball = useAnimatedStyle(() => ({
    transform: [{ translateX: -span * (1 - across.value) }, { translateY: -roof * height.value }, { rotate: `${turn.value}deg` }],
  }));

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (t.reduceMotion) return;
    // One small hop when the page opens: it wants to play.
    height.set(withDelay(launchDelay() + 1100, withSequence(withTiming(0.34, { duration: 230, easing: rise }), withTiming(0, { duration: 230, easing: drop }), withTiming(0.08, { duration: 110, easing: rise }), withTiming(0, { duration: 110, easing: drop }))));
  }, [height, t.reduceMotion]);

  const finish = (): void => {
    const count = flight.current.hits;
    flight.current = { ...flight.current, up: false };
    const isBest = count > (useAppStore.getState().settings.keepUpsBest ?? 0);
    if (isBest) {
      useAppStore.getState().setSettings({ keepUpsBest: count });
      playSound('gameMe');
      buzz('game');
    }
    announceScore(isBest ? `${count} in a row. New best!` : `${count} in a row.`);
    setPhase(isBest ? 'record' : 'over');
    // Two last bounces, then it rolls back to its corner.
    height.set(withSequence(ReduceMotion.Never, move(0.22, 170, rise), move(0, 170, drop), move(0.06, 90, rise), move(0, 90, drop)));
    across.set(move(1, 520, Easing.out(Easing.cubic)));
    timer.current = setTimeout(() => setPhase('ready'), RESULT_MS);
  };

  const send = (count: number): void => {
    clearTimeout(timer.current);
    const ms = flightMs(count);
    flight.current = { at: performance.now(), ms, hits: count, up: true, missed: false };
    setHits(count);
    setPhase('playing');
    playSound('let');
    buzz();
    height.set(withSequence(ReduceMotion.Never, move(1, ms / 2, rise), move(0, ms / 2, drop)));
    across.set(move(scatter(count + 1), ms));
    turn.set(move(turn.get() + (count % 2 ? -200 : 200), ms));
    timer.current = setTimeout(finish, ms + LATE_MS);
  };

  const swing = (): void => {
    const { at, ms, hits: count, up, missed } = flight.current;
    if (!up || missed) return;
    const result = judgeSwing(performance.now() - at, ms);
    if (result === 'hit') send(count + 1);
    // Swung too soon: nothing left to hit it with, so it drops.
    if (result === 'early') flight.current = { ...flight.current, missed: true };
  };

  const pressIn = (): void => {
    counted.current = flight.current.up;
    if (counted.current) swing();
  };
  const press = (): void => {
    if (counted.current) counted.current = false;
    else if (flight.current.up) swing(); // A screen reader presses without touching.
    else send(0);
  };

  const playing = phase === 'playing';
  const note = { ready: best ? 'Keep-ups' : 'Tap the ball', playing: 'Keep it up', over: `Best ${best ?? 0}`, record: 'New best!' }[phase];
  return (
    <Pressable
      testID="keep-ups"
      accessibilityRole="button"
      accessibilityLabel={`Keep-ups, a small game. ${best ? `Your best is ${best}. ` : ''}Tap each time the ball drops to keep it in the air.`}
      onPressIn={pressIn}
      onPress={press}
      onFocus={(e) => setFocused(byKeyboard(e))}
      onBlur={() => setFocused(false)}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({
        position: 'absolute',
        left: box.x,
        top: box.y,
        width: box.width,
        height: box.height,
        backgroundColor: hovered && !playing ? 'rgba(255,255,255,0.08)' : 'transparent',
        borderColor: '#FFFFFF',
        borderWidth: focused && !playing ? 6 : 0,
      })}
    >
      <Rise index={index} style={[styles.inside, { paddingBottom: 2 * lift }]}>
        <Text testID="keep-ups-count" style={[t.type.numeral, { fontSize: figure, lineHeight: line }]}>
          {showing}
        </Text>
        <Text numberOfLines={1} style={{ ...t.fonts.bodyBold, fontSize: 16, lineHeight: NOTE_LINE, color: t.color.text }}>{note}</Text>
      </Rise>
      <View pointerEvents="none" style={[styles.ball, { bottom: floor }]}>
        <Animated.View style={ball}>
          <SeamMark size={size} decorative />
        </Animated.View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  inside: { flex: 1, justifyContent: 'center', paddingLeft: EDGE, paddingRight: 2 },
  ball: { position: 'absolute', right: EDGE },
});
