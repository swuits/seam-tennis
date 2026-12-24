/**
 * Postage stamp (after dqnamo's "Stamp"): a perforated frame for achievements. Each stamp is
 * printed slightly askew, like it was pressed into a passport by hand. Unearned stamps are a
 * dashed outline you can still read, so you know what to chase.
 */
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import { STAMPS, StampId } from '@/domain/lore';
import { courts } from '@/theme/tokens';
import { useTheme } from '@/theme';

const W = 96;
const H = 112;
const HOLE = 3.2;
const GAP = 10;

/** Stable small tilt per stamp, -3°…3°. */
export function tiltFor(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return (h % 7) - 3;
}

export function Stamp({ id, count, earned = true }: { id: StampId; count?: number; earned?: boolean }) {
  const t = useTheme();
  const info = STAMPS[id];
  const toneColor = { ball: t.color.ball, clay: courts.clay, grass: courts.grass, hard: courts.hard, ink: t.isDark ? '#2A2E35' : '#0E0F12' }[info.tone];
  const onTone = info.tone === 'ball' ? t.color.onBall : '#FFFFFF';
  const bg = earned && !t.isHighContrast ? toneColor : t.color.bg;
  const fg = earned && !t.isHighContrast ? onTone : t.color.textMuted;
  const holes: { cx: number; cy: number }[] = [];
  for (let x = GAP / 2; x < W; x += GAP) holes.push({ cx: x, cy: 0 }, { cx: x, cy: H });
  for (let y = GAP / 2; y < H; y += GAP) holes.push({ cx: 0, cy: y }, { cx: W, cy: y });
  return (
    <View
      accessible
      accessibilityLabel={`${info.name} stamp${earned ? (count && count > 1 ? `, earned ${count} times` : ', earned') : ', not earned yet'}. ${info.detail}`}
      style={[styles.wrap, { transform: [{ rotate: `${earned ? tiltFor(id) : 0}deg` }] }]}
    >
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        <Rect x={0} y={0} width={W} height={H} fill={bg} stroke={earned ? 'none' : t.color.hairline} strokeDasharray={earned ? undefined : '4 4'} strokeWidth={1.5} />
        {earned ? holes.map((h, i) => <Circle key={i} cx={h.cx} cy={h.cy} r={HOLE} fill={t.color.bg} />) : null}
        <Rect x={8} y={8} width={W - 16} height={H - 16} fill="none" stroke={fg} strokeOpacity={0.35} strokeWidth={1} />
      </Svg>
      <View style={styles.inner}>
        <Text style={[styles.mark, { color: fg, ...t.fonts.display, fontSize: info.mark.length > 5 ? 14 : info.mark.length > 4 ? 17 : 20 }]} numberOfLines={1}>
          {info.mark}
        </Text>
        <Text style={[styles.name, { color: fg, ...t.fonts.quote }]} numberOfLines={2}>
          {info.name}
        </Text>
        {count && count > 1 ? <Text style={[styles.count, { color: fg, ...t.fonts.bodyBold }]}>×{count}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: W, height: H },
  inner: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 14, gap: 4 },
  mark: { fontSize: 20, letterSpacing: -0.4 },
  // 13 pt is the largest size at which "Breadstick" fits on one line in SF italic.
  name: { fontSize: 13, lineHeight: 16, textAlign: 'center' },
  count: { position: 'absolute', bottom: 12, right: 14, fontSize: 10, letterSpacing: 0.4 },
});
