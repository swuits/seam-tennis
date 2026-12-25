/**
 * The painted court behind Home, live scoring and the welcome. Lines draw themselves on the first
 * time, and a change of surface repaints the whole court instead of cutting to a new colour.
 */
import { useEffect } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, { DerivedValue, Easing, interpolateColor, ReduceMotion, useAnimatedProps, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';
import { CourtPlan } from '@/domain/courtPlan';
import { launchDelay } from '@/lib/launchClock';
import { useTheme } from '@/theme';
import { courtPaint, CourtSurface } from '@/theme/tokens';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const LINE = 4;
const REPAINT_MS = 700;
const DRAW_MS = 1100;
const STRIPE = 46;

/** A colour that eases to its next value from wherever it is now. */
export function usePaint(color: string): DerivedValue<string> {
  const from = useSharedValue(color);
  const to = useSharedValue(color);
  const p = useSharedValue(1);
  const shown = useDerivedValue(() => interpolateColor(p.value, [0, 1], [from.value, to.value]));
  useEffect(() => {
    if (to.value === color) return;
    from.set(shown.value);
    to.set(color);
    p.set(0);
    p.set(withTiming(1, { duration: REPAINT_MS, reduceMotion: ReduceMotion.System }));
  }, [color, from, to, p, shown]);
  return shown;
}

function DrawnLine({ d, length, index, color }: { d: string; length: number; index: number; color: string }) {
  const t = useTheme();
  const p = useSharedValue(t.reduceMotion ? 1 : 0);
  useEffect(() => {
    p.set(withDelay(launchDelay() + index * 70, withTiming(1, { duration: DRAW_MS, easing: Easing.bezier(0.4, 0, 0.1, 1), reduceMotion: ReduceMotion.System })));
  }, [p, index]);
  // Two extra points of dash hide the hairline a finished line would otherwise show at its seam.
  const props = useAnimatedProps(() => ({ strokeDashoffset: (length + 2) * (1 - p.value) }));
  return <AnimatedPath d={d} stroke={color} strokeWidth={LINE} strokeDasharray={`${length + 2} ${length + 2}`} fill="none" animatedProps={props} />;
}

export function CourtBackdrop({ plan, surface, net = true }: { plan: CourtPlan; surface: CourtSurface; net?: boolean }) {
  const t = useTheme();
  const paint = courtPaint(surface, t.mode);
  const inside = usePaint(paint.in);
  const outside = usePaint(paint.out);
  // Plain views, not SVG: on the web react-native-svg ignores an animated `fill`.
  const inStyle = useAnimatedStyle(() => ({ backgroundColor: inside.value }));
  const outStyle = useAnimatedStyle(() => ({ backgroundColor: outside.value }));
  const { width, height, court } = plan;
  const stripes = surface === 'grass' && !t.isHighContrast ? Array.from({ length: Math.floor(court.height / STRIPE / 2) }, (_, i) => `M${court.x} ${court.y + (i * 2 + 1) * STRIPE}h${court.width}v${STRIPE}h${-court.width}Z`).join('') : '';
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <Animated.View style={[StyleSheet.absoluteFill, outStyle]} />
      <Animated.View testID="court-paint" style={[{ position: 'absolute', left: court.x, top: court.y, width: court.width, height: court.height }, inStyle]} />
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        {stripes ? <Path d={stripes} fill="#0B2A08" fillOpacity={0.13} /> : null}
        {plan.lines.map((l, i) => (
          <DrawnLine key={i} d={l.d} length={l.length} index={i} color={paint.line} />
        ))}
      </Svg>
      {/* The playing surface is gritty; the run-off stays smooth, so it joins the rest of the screen. */}
      {t.isHighContrast ? null : (
        <Image source={require('../../../assets/court-grain.png')} resizeMode="repeat" style={{ position: 'absolute', left: court.x, top: court.y, width: court.width, height: court.height }} />
      )}
      {net ? <Net plan={plan} color={paint.line} /> : null}
    </View>
  );
}

const NET_DEPTH = 22;

/** The net from above and a little in front: posts, white tape, mesh, and the shade under it. */
export function Net({ plan, color }: { plan: CourtPlan; color: string }) {
  const t = useTheme();
  const x = plan.court.x - 14;
  const width = plan.court.width + 28;
  const step = 7;
  const mesh = Array.from({ length: Math.ceil(width / step) + 4 }, (_, i) => `M${i * step - 24} 0l${NET_DEPTH} ${NET_DEPTH}M${i * step} 0l${-NET_DEPTH} ${NET_DEPTH}`).join('');
  return (
    <View pointerEvents="none" aria-hidden style={{ position: 'absolute', left: x, top: plan.net - 6, width, height: 40 }}>
      {t.isHighContrast ? null : (
        <Svg width={width} height={40} style={StyleSheet.absoluteFill}>
          <Rect x={8} y={6} width={width - 6} height={28} fill="#000000" fillOpacity={0.16} />
          <Rect y={6} width={width} height={NET_DEPTH - 6} fill="#0B1220" fillOpacity={0.22} />
          <Path d={mesh} stroke="#0B1220" strokeOpacity={0.5} strokeWidth={1.2} />
        </Svg>
      )}
      <View style={[styles.tape, { backgroundColor: color }]} />
      <View style={[styles.post, { left: -5, borderColor: color, borderWidth: t.isHighContrast ? 1.5 : 0 }]} />
      <View style={[styles.post, { right: -5, borderColor: color, borderWidth: t.isHighContrast ? 1.5 : 0 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  tape: { position: 'absolute', left: 0, right: 0, top: 2, height: 7 },
  post: { position: 'absolute', top: -5, width: 9, height: 34, borderRadius: 4, backgroundColor: '#101820' },
});
