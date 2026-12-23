import { ReactNode, useEffect, useRef, useState } from 'react';
import { StyleProp, Text, TextStyle, View, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  SlideInDown,
  SlideOutUp,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/theme';
import { enterUp, springs } from '@/theme/motion';

/** Wraps a block so it rises into place on mount, staggered by `index`. */
export function Rise({ children, index = 0, style }: { children: ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Animated.View entering={enterUp(index)} style={style}>
      {children}
    </Animated.View>
  );
}

const rollIn = SlideInDown.springify(320).dampingRatio(0.9).reduceMotion(ReduceMotion.System);
const rollOut = SlideOutUp.duration(160).reduceMotion(ReduceMotion.System);

/**
 * A score value that rolls like a broadcast scoreboard: the old value slides up and out,
 * the new one rises in. Clipped to its own box so nothing spills over neighbours.
 */
export function RollingText({ value, style, height }: { value: string; style?: StyleProp<TextStyle>; height: number }) {
  return (
    <View style={{ height, overflow: 'hidden', justifyContent: 'center' }} importantForAccessibility="no-hide-descendants">
      <Animated.Text key={value} entering={rollIn} exiting={rollOut} style={[style, { lineHeight: height }]}>
        {value}
      </Animated.Text>
    </View>
  );
}

/**
 * Progress bar that grows with a spring. Animates `scaleX` from the left edge rather
 * than width, so it stays on the compositor and never triggers layout.
 */
export function GrowBar({ pct, color, track, height = 8 }: { pct: number; color: string; track: string; height?: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withSpring(Math.max(0, Math.min(1, pct)), springs.settle);
  }, [pct, p]);
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: p.value }] }));
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: track, overflow: 'hidden' }}>
      <Animated.View style={[{ height: '100%', width: '100%', backgroundColor: color, borderRadius: height / 2, transformOrigin: 'left' }, fill]} />
    </View>
  );
}

/** Gentle recording pulse (1.4 s cycle — well above the 5 s vestibular-trigger range). */
export function PulseDot({ color, active, size = 10 }: { color: string; active: boolean; size?: number }) {
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = active
      ? withRepeat(
          withSequence(withTiming(0.35, { duration: 700, easing: Easing.inOut(Easing.quad) }), withTiming(1, { duration: 700, easing: Easing.inOut(Easing.quad) })),
          -1,
          false,
          undefined,
          ReduceMotion.System,
        )
      : withTiming(1, { duration: 150 });
  }, [active, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]} />;
}

/** Briefly flashes its children with a highlight when `trigger` changes (e.g. a game is won). */
export function Flash({ trigger, color, children, style }: { trigger: unknown; color: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const a = useSharedValue(0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    a.value = withSequence(withTiming(0.55, { duration: 90 }), withTiming(0, { duration: 520, easing: Easing.out(Easing.quad) }));
  }, [trigger, a]);
  const overlay = useAnimatedStyle(() => ({ opacity: a.value }));
  return (
    <View style={style}>
      {children}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color, borderRadius: 20 }, overlay]} />
    </View>
  );
}

const SCRAMBLE_CHARS = '0123456789ADV—·';

/**
 * Scramble text (after dqnamo's "Scramble Text"): when the value changes, characters flicker
 * through random glyphs and lock in left to right, like a stadium board resolving. Instant
 * under Reduce Motion; screen readers only ever get the final value.
 */
export function ScrambleText({ value, style, durationMs = 320 }: { value: string; style?: StyleProp<TextStyle>; durationMs?: number }) {
  const t = useTheme();
  const [shown, setShown] = useState(value);
  const first = useRef(true);
  useEffect(() => {
    if (first.current || t.reduceMotion) {
      first.current = false;
      setShown(value);
      return;
    }
    const start = Date.now();
    const id = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / durationMs);
      const locked = Math.floor(p * value.length);
      setShown(
        [...value].map((ch, i) => (i < locked || ch === ' ' ? ch : SCRAMBLE_CHARS[Math.floor(Math.random() * SCRAMBLE_CHARS.length)])).join(''),
      );
      if (p >= 1) {
        clearInterval(id);
        setShown(value);
      }
    }, 40);
    return () => clearInterval(id);
  }, [value, durationMs, t.reduceMotion]);
  return (
    <Text style={style} accessibilityLabel={value}>
      {shown}
    </Text>
  );
}
