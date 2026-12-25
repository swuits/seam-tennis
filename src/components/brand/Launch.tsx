/**
 * The opening. The splash logo is already a ball, so it behaves like one: it hops, spins once,
 * bounces on a line that shoots out from the impact, and flies to its place on the first
 * screen, where it becomes the logo in the header (or the big ball in the welcome).
 *
 * About 1.1 s, and never in the way: touches pass straight through it. It gives way to a quick
 * fade under Reduce Motion, when a match is live (someone is waiting to score), and on a page
 * reload in the browser.
 */
import { usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { createContext, ReactNode, RefObject, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { HostInstance, Platform, StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { SeamBall } from '@/components/brand/SeamBall';
import { useCourtSurface } from '@/components/court/useCourtSurface';
import { needsWelcome } from '@/domain/onboarding';
import { TURN } from '@/domain/ballGeometry';
import { buzz } from '@/lib/feedback';
import { setReveal } from '@/lib/launchClock';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { courtPaint } from '@/theme/tokens';

/** The mark inside the native splash image: 160 pt wide, 93.75% of it the mark's box (app.json, generate-icons). */
const SPLASH_MARK = 150;
const HOLD = 60;
const RISE = 240;
const FALL = 230;
const HOP = 92;
const FLY = 520;
const IMPACT = HOLD + RISE + FALL;
const CONTACT = 50;
const QUICK_FADE = 220;

type Target = RefObject<HostInstance | null>;
interface LaunchValue {
  /** True once the ball has arrived and the real logo should show. */
  landed: boolean;
  register: (target: Target) => () => void;
}

const LaunchContext = createContext<LaunchValue>({ landed: true, register: () => () => undefined });
export const useLaunch = (): LaunchValue => useContext(LaunchContext);

/** An invisible landing spot the opening's ball flies to. */
export function LaunchTarget({ size, children }: { size: number; children: (landed: boolean) => ReactNode }) {
  const { landed, register } = useLaunch();
  const ref = useRef<HostInstance>(null);
  useEffect(() => register(ref), [register]);
  return (
    <View ref={ref} collapsable={false} style={{ width: size, height: size }}>
      {children(landed)}
    </View>
  );
}

const OPENED = 'seam-opened';

/** In a browser the opening plays once per tab, not on every reload. */
function firstOpen(): boolean {
  if (Platform.OS !== 'web') return true;
  try {
    if (sessionStorage.getItem(OPENED)) return false;
    sessionStorage.setItem(OPENED, '1');
  } catch {
    return false; // Storage blocked: skip the flourish rather than replay it forever.
  }
  return true;
}

export function Launch({ ready, children }: { ready: boolean; children: ReactNode }) {
  const t = useTheme();
  const osReduced = useReducedMotion();
  const [playing, setPlaying] = useState(true);
  /** Which opening to play: decided once, before the first screen mounts, so its entrances can wait. */
  const [style, setStyle] = useState<'full' | 'quick' | null>(null);
  const [landed, setLanded] = useState(false);
  const target = useRef<Target | null>(null);

  useEffect(() => {
    if (!ready || style) return;
    // A tick later, so the still ball is on screen before the splash behind it goes.
    const timer = setTimeout(() => {
      const onCourt = Object.values(useAppStore.getState().matches).some((m) => m.status === 'live' && m.points.length > 0);
      const full = firstOpen() && !osReduced && !t.reduceMotion && !onCourt;
      if (full) setReveal(IMPACT + CONTACT);
      setStyle(full ? 'full' : 'quick');
    }, 0);
    return () => clearTimeout(timer);
  }, [ready, style, osReduced, t.reduceMotion]);

  const register = useCallback((next: Target) => {
    target.current = next;
    return () => {
      if (target.current === next) target.current = null;
    };
  }, []);
  const land = useCallback(() => setLanded(true), []);
  const done = useCallback(() => {
    setLanded(true);
    setPlaying(false);
  }, []);
  const value = useMemo(() => ({ landed, register }), [landed, register]);

  return (
    <LaunchContext.Provider value={value}>
      {style ? children : null}
      {playing ? <Opening play={style} target={target} onLand={land} onDone={done} /> : null}
    </LaunchContext.Provider>
  );
}

function Opening({ play, target, onLand, onDone }: { play: 'full' | 'quick' | null; target: RefObject<Target | null>; onLand: () => void; onDone: () => void }) {
  const t = useTheme();
  const osDark = useColorScheme() === 'dark';
  const { width, height } = useWindowDimensions();
  // Starts on the native splash's own colour (it follows the phone), then eases to the app's theme.
  const splashBg = Platform.OS !== 'web' && osDark ? '#0B0C0E' : '#FFFFFF';
  const path = usePathname();
  const surface = useCourtSurface();
  const fresh = useAppStore(needsWelcome);
  // Home and the welcome are courts: the cover turns into the court the ball is about to land on.
  const court = path === '/welcome' || path === '/' ? courtPaint(path === '/' && !fresh ? surface : 'hard', t.mode) : null;
  const appBg = court?.out ?? t.color.bg;

  const angle = useSharedValue(0);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const scale = useSharedValue(1);
  const squash = useSharedValue(0);
  const line = useSharedValue(0);
  const lineFade = useSharedValue(1);
  const tint = useSharedValue(0);
  const cover = useSharedValue(1);
  const ball = useSharedValue(1);

  useEffect(() => {
    if (!play) return;
    SplashScreen.hide();
    if (Platform.OS === 'web') document.getElementById('boot')?.remove();

    const timers: ReturnType<typeof setTimeout>[] = [];
    const after = (ms: number, fn: () => void): void => {
      timers.push(setTimeout(fn, ms));
    };

    if (play === 'quick') {
      onLand();
      cover.set(withTiming(0, { duration: QUICK_FADE }));
      ball.set(withTiming(0, { duration: QUICK_FADE }));
      after(QUICK_FADE, onDone);
      return () => timers.forEach(clearTimeout);
    }

    tint.set(withTiming(1, { duration: IMPACT }));
    angle.set(withDelay(HOLD, withTiming(TURN, { duration: RISE + FALL + CONTACT + FLY, easing: Easing.bezier(0.45, 0, 0.2, 1) })));
    y.set(withDelay(HOLD, withSequence(withTiming(-HOP, { duration: RISE, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: FALL, easing: Easing.in(Easing.quad) }))));
    squash.set(withDelay(IMPACT - 10, withSequence(withTiming(1, { duration: CONTACT }), withSpring(0, { dampingRatio: 0.5, duration: 420 }))));
    line.set(withDelay(IMPACT, withTiming(1, { duration: 420, easing: Easing.bezier(0.16, 1, 0.3, 1) })));
    lineFade.set(withDelay(IMPACT + 110, withTiming(0, { duration: 170 })));
    after(IMPACT, () => buzz('point'));

    const fly = (tx: number, ty: number, size: number): void => {
      const glide = { duration: FLY, easing: Easing.bezier(0.5, 0, 0.15, 1) };
      // Up fast and across later: the two curves together make the arc of a bounce.
      y.set(withTiming(ty, { duration: FLY, easing: Easing.bezier(0.16, 0.9, 0.3, 1) }));
      x.set(withTiming(tx, glide));
      scale.set(withTiming(size / SPLASH_MARK, glide));
      after(FLY + 20, onDone);
    };
    after(IMPACT + CONTACT, () => {
      cover.set(withTiming(0, { duration: 280, easing: Easing.out(Easing.quad) }));
      const spot = target.current?.current;
      if (!spot) {
        ball.set(withTiming(0, { duration: 200 }));
        after(280, onDone);
        return;
      }
      spot.measureInWindow((left, top, w, h) => fly(left + w / 2 - width / 2, top + h / 2 - height / 2, w));
    });
    return () => timers.forEach(clearTimeout);
    // Plays exactly once, when the app is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play]);

  const coverStyle = useAnimatedStyle(() => ({ opacity: cover.value, backgroundColor: interpolateColor(tint.value, [0, 1], [splashBg, appBg]) }));
  const ballStyle = useAnimatedStyle(() => ({
    opacity: ball.value,
    transform: [
      { translateX: x.value },
      // Squashing keeps the bottom of the ball on the line.
      { translateY: y.value + squash.value * SPLASH_MARK * 0.06 * scale.value },
      { scaleX: scale.value * (1 + squash.value * 0.1) },
      { scaleY: scale.value * (1 - squash.value * 0.13) },
    ],
  }));
  const lineStyle = useAnimatedStyle(() => ({ opacity: line.value > 0 ? lineFade.value : 0, transform: [{ scaleX: line.value }] }));

  return (
    <View testID="opening" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, coverStyle]} />
      <View style={[StyleSheet.absoluteFill, styles.centre]}>
        <Animated.View style={[styles.line, { top: height / 2 + SPLASH_MARK * 0.46, backgroundColor: court?.line ?? t.color.text }, lineStyle]} />
        <Animated.View style={ballStyle}>
          <SeamBall size={SPLASH_MARK} angle={angle} />
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', left: 0, right: 0, height: 4 },
});
