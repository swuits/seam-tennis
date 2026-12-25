/**
 * The umpire's scorecard, printed like a receipt (after dqnamo's "Receipt Printer"): it feeds
 * out line by line when it appears, with a torn zig-zag edge. A keepsake summary of the match.
 */
import { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Enter } from '@/components/ui/Enter';
import { useTheme } from '@/theme';
import { arrivals } from '@/theme/motion';
import { INK, poster } from '@/theme/tokens';

export interface ScorecardLine {
  label: string;
  value: string;
}

/** Zig-zag path for the torn bottom edge. */
export function zigzag(width: number, tooth = 10, depth = 6): string {
  let d = `M0,0 L${width},0 L${width},${depth}`;
  const n = Math.max(1, Math.round(width / tooth));
  const step = width / n;
  for (let i = n; i > 0; i--) d += ` L${(i - 0.5) * step},0 L${(i - 1) * step},${depth}`;
  return `${d} Z`;
}

export function Scorecard({ title, subtitle, lines, footer, width = 320 }: { title: string; subtitle?: string; lines: ScorecardLine[]; footer?: ReactNode; width?: number }) {
  const t = useTheme();
  // Printed on yellow slips in every theme; only high contrast goes back to black and white.
  const paper = t.isHighContrast ? t.color.bg : poster.sun;
  const ink = t.isHighContrast ? t.color.text : INK;
  const mono = { ...t.fonts.bodyMedium, fontVariant: ['tabular-nums'] as const, color: ink };
  return (
    <View
      accessible
      accessibilityLabel={`${title}. ${lines.map((l) => `${l.label}: ${l.value}`).join('. ')}`}
      style={[styles.wrap, { width: '100%', maxWidth: width }]}
    >
      <View style={[styles.paper, { backgroundColor: paper, borderColor: t.color.border, borderWidth: t.isHighContrast ? 1.5 : 0 }]}>
        <Text style={[t.type.cardTitle, { textAlign: 'center', color: ink }]}>{title}</Text>
        {subtitle ? <Text style={[t.type.small, { textAlign: 'center', marginTop: 2, color: ink }]}>{subtitle}</Text> : null}
        <View style={[styles.rule, { borderColor: ink }]} />
        {lines.map((l, i) => (
          <Enter
            key={l.label}
            arrival={arrivals.line(i)}
            style={styles.line}
          >
            <Text style={[mono, { fontSize: 15 }]}>{l.label}</Text>
            <View style={[styles.leader, { borderColor: ink }]} />
            <Text style={[mono, { fontSize: 15, ...t.fonts.bodyBold }]}>{l.value}</Text>
          </Enter>
        ))}
        <View style={[styles.rule, { borderColor: ink }]} />
        {footer}
      </View>
      <Svg width="100%" height={6} viewBox={`0 0 ${width} 6`} preserveAspectRatio="none" style={{ marginTop: -StyleSheet.hairlineWidth }}>
        <Path d={zigzag(width)} fill={paper} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'center' },
  paper: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 10, borderBottomWidth: 0, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  rule: { borderTopWidth: 1, borderStyle: 'dashed', marginVertical: 10 },
  line: { flexDirection: 'row', alignItems: 'flex-end', paddingVertical: 3, gap: 6 },
  leader: { flex: 1, borderBottomWidth: 1, borderStyle: 'dotted', marginBottom: 4 },
});
