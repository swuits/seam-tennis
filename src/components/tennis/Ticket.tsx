/**
 * Match ticket (after dqnamo's "Ticket"): a perforated card with a tear-off stub.
 * The barcode is the match itself: one bar per point, tall for points you won, short for
 * points you lost, so a glance at the stub shows how the match flowed.
 */
import { ReactNode } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { Point } from '@/domain/types';
import { useTheme } from '@/theme';

export interface Bar {
  x: number;
  h: number;
  won: boolean;
}

/** Lays out up to `max` points as bars across `width` (most recent points if there are more). */
export function barcodeBars(points: readonly Pick<Point, 'winner'>[], width: number, height: number, max = 90): Bar[] {
  const pts = points.slice(-max);
  if (!pts.length) return [];
  const step = width / pts.length;
  return pts.map((p, i) => ({ x: i * step, h: p.winner === 'me' ? height : height * 0.45, won: p.winner === 'me' }));
}

export function Barcode({ points, width, height = 26, color }: { points: readonly Pick<Point, 'winner'>[]; width: number; height?: number; color?: string }) {
  const t = useTheme();
  const bars = barcodeBars(points, width, height);
  const step = bars.length > 1 ? bars[1].x - bars[0].x : width;
  const w = Math.max(1, Math.min(3, step * 0.55));
  return (
    <Svg width={width} height={height} accessible={false}>
      {bars.map((b, i) => (
        <Rect key={i} x={b.x} y={height - b.h} width={w} height={b.h} rx={w / 2} fill={color ?? t.color.text} opacity={b.won ? 1 : 0.35} />
      ))}
    </Svg>
  );
}

export function Ticket({ children, stub, style, accent }: { children: ReactNode; stub?: ReactNode; style?: StyleProp<ViewStyle>; accent?: string }) {
  const t = useTheme();
  const notch = { backgroundColor: t.color.bg, borderColor: t.color.border, borderWidth: t.isHighContrast ? 1.5 : StyleSheet.hairlineWidth };
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: t.color.surface, borderColor: t.isHighContrast ? t.color.border : t.color.border, borderWidth: t.isHighContrast ? 1.5 : StyleSheet.hairlineWidth },
        !t.isDark && !t.isHighContrast ? styles.shadow : null,
        style,
      ]}
    >
      {accent ? <View style={[styles.accent, { backgroundColor: accent }]} /> : null}
      <View style={styles.body}>{children}</View>
      {stub ? (
        <>
          <View style={styles.perf}>
            <View style={[styles.notch, styles.notchL, notch]} />
            <View style={[styles.dash, { borderColor: t.color.hairline }]} />
            <View style={[styles.notch, styles.notchR, notch]} />
          </View>
          <View style={styles.stub}>{stub}</View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, marginBottom: 12, overflow: 'visible' },
  shadow: { shadowColor: '#0E0F12', shadowOpacity: 0.05, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  accent: { position: 'absolute', left: 18, top: 0, width: 28, height: 3, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  body: { padding: 18, paddingBottom: 14 },
  perf: { height: 18, justifyContent: 'center' },
  dash: { marginHorizontal: 16, borderTopWidth: 1.5, borderStyle: 'dashed' },
  notch: { position: 'absolute', width: 18, height: 18, borderRadius: 9, top: 0 },
  notchL: { left: -9 },
  notchR: { right: -9 },
  stub: { paddingHorizontal: 18, paddingTop: 6, paddingBottom: 14 },
});
