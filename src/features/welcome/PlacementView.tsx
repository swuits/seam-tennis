/**
 * A viewfinder you can drag: raise the phone and the far court opens up. The court is a real
 * perspective projection (domain/courtView), so what you see is what the camera would see.
 */
import { useEffect, useRef, useState } from 'react';
import { GestureResponderEvent, Platform, StyleSheet, Text, View } from 'react-native';
import Animated, { interpolateColor, SharedValue, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { CLEAR_HEIGHT, courtPaths, Framing, framing, MAX_HEIGHT, MIN_HEIGHT, rubberBand, VIEW } from '@/domain/courtView';
import { buzz } from '@/lib/feedback';
import { useTheme } from '@/theme';
import { springs } from '@/theme/motion';
import { courts } from '@/theme/tokens';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

const ADVICE: Record<Framing, string> = {
  low: 'Too low: the net hides the far end.',
  better: 'Better. A little higher.',
  good: 'That’s it: the far baseline clears the net.',
};
const STEP = 0.3;
const BRACKETS = 'M12 34V12H34M286 12H308V34M308 146V168H286M34 168H12V146';

export function PlacementView({ width }: { width: number }) {
  const t = useTheme();
  const viewHeight = (width * VIEW.height) / VIEW.width;
  const h = useSharedValue(MIN_HEIGHT + 0.2);
  const [shown, setShown] = useState<{ framing: Framing; metres: number }>({ framing: 'low', metres: 0.5 });
  const grab = useRef({ y: 0, h: 0 });
  const paths = useDerivedValue(() => courtPaths(h.value));

  // It shows itself once: the phone climbs most of the way, and leaves the last bit to you.
  useEffect(() => {
    h.set(withDelay(500, withSpring((CLEAR_HEIGHT * 2) / 3 + 0.1, { dampingRatio: 1, duration: 1100 })));
  }, [h]);

  useAnimatedReaction(
    () => ({ framing: framing(h.value), metres: Math.round(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, h.value)) * 10) / 10 }),
    (now, before) => {
      if (before && (now.framing !== before.framing || now.metres !== before.metres)) scheduleOnRN(setShown, now);
    },
  );
  const good = shown.framing === 'good';
  const wasGood = useRef(false);
  useEffect(() => {
    if (good && !wasGood.current) buzz('game');
    wasGood.current = good;
  }, [good]);

  const lit = useSharedValue(0);
  useEffect(() => {
    lit.set(withTiming(good ? 1 : 0, { duration: 180 }));
  }, [good, lit]);

  const surface = useAnimatedProps(() => ({ d: paths.value.surface }));
  const lines = useAnimatedProps(() => ({ d: paths.value.lines }));
  const net = useAnimatedProps(() => ({ d: paths.value.net }));
  const tape = useAnimatedProps(() => ({ d: paths.value.tape }));
  const wall = useAnimatedProps(() => ({ height: Math.max(0, paths.value.horizon) }));
  const ball = t.color.ball;
  const brackets = useAnimatedProps(() => ({ stroke: interpolateColor(lit.value, [0, 1], ['#FFFFFF', ball]) }));

  const step = (by: number): void => h.set(withSpring(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, h.value + by)), springs.settle));
  const metresPerPt = (MAX_HEIGHT - MIN_HEIGHT) / viewHeight;
  const onKeyDown = (e: { key: string; preventDefault: () => void }): void => {
    const by = { ArrowUp: STEP, ArrowRight: STEP, ArrowDown: -STEP, ArrowLeft: -STEP }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    step(by);
  };
  const release = (): void => h.set(withSpring(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, h.value)), springs.settle));

  return (
    <View>
      <View
        testID="placement"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Phone height"
        accessibilityHint="Raise the phone to see more of the far court"
        aria-valuemin={MIN_HEIGHT}
        aria-valuemax={MAX_HEIGHT}
        aria-valuenow={shown.metres}
        aria-valuetext={`${shown.metres} metres. ${ADVICE[shown.framing]}`}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? STEP : -STEP)}
        {...(Platform.OS === 'web' ? ({ tabIndex: 0, onKeyDown } as object) : null)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e: GestureResponderEvent) => {
          grab.current = { y: e.nativeEvent.pageY, h: h.value };
          h.set(h.value); // Catch it mid-flight.
        }}
        onResponderMove={(e: GestureResponderEvent) => h.set(rubberBand(grab.current.h + (grab.current.y - e.nativeEvent.pageY) * metresPerPt))}
        onResponderRelease={release}
        onResponderTerminate={release}
        style={[styles.finder, { width, height: viewHeight }, Platform.OS === 'web' ? ({ touchAction: 'none', cursor: 'ns-resize' } as object) : null]}
      >
        <Svg width={width} height={viewHeight} viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} pointerEvents="none">
          <Rect width={VIEW.width} height={VIEW.height} fill="#2F6B57" />
          <AnimatedRect animatedProps={wall} width={VIEW.width} fill="#1C3A30" />
          <AnimatedPath animatedProps={surface} fill={courts.hard} />
          <AnimatedPath animatedProps={lines} stroke="#FFFFFF" strokeWidth={1.6} strokeLinejoin="round" fill="none" />
          <AnimatedPath animatedProps={net} fill="#0E0F12" fillOpacity={0.6} />
          <AnimatedPath animatedProps={tape} stroke="#FFFFFF" strokeWidth={2.4} fill="none" />
          <AnimatedPath animatedProps={brackets} d={BRACKETS} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
        <Rail h={h} height={viewHeight} />
      </View>
      <View style={styles.caption} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
        <Text style={[t.type.bodyStrong, { flex: 1 }]}>{ADVICE[shown.framing]}</Text>
        <Text style={[t.type.body, { color: t.color.textMuted, fontVariant: ['tabular-nums'] }]}>{shown.metres.toFixed(1)} m</Text>
      </View>
    </View>
  );
}

/** The fence post, with the phone clipped to it. */
function Rail({ h, height }: { h: SharedValue<number>; height: number }) {
  const travel = height - 64;
  const phone = useAnimatedStyle(() => ({ transform: [{ translateY: -((h.value - MIN_HEIGHT) / (MAX_HEIGHT - MIN_HEIGHT)) * travel }] }));
  return (
    <View pointerEvents="none" style={styles.rail}>
      <View style={styles.post} />
      <Animated.View style={[styles.phone, phone]}>
        <View style={styles.lens} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  finder: { borderRadius: 24, overflow: 'hidden', backgroundColor: '#2F6B57' },
  caption: { flexDirection: 'row', gap: 12, marginTop: 14, minHeight: 44 },
  rail: { position: 'absolute', right: 26, top: 24, bottom: 24, width: 34, alignItems: 'center', justifyContent: 'flex-end' },
  post: { position: 'absolute', top: 0, bottom: 0, width: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.45)' },
  phone: { width: 34, height: 18, borderRadius: 5, backgroundColor: '#0E0F12', borderWidth: 1.5, borderColor: '#FFFFFF', justifyContent: 'center', paddingLeft: 4 },
  lens: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#E1F53E' },
});
