/** Labelled horizontal bars. Every bar carries its number, so colour is never the only cue. */
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme';

export interface Bar {
  label: string;
  /** Text at the end of the row, e.g. "62% (18 of 29)". */
  value: string;
  /** 0..1 */
  share: number;
  side?: 'me' | 'opp';
}

export function Bars({ bars, midline }: { bars: readonly Bar[]; /** Draw a tick at 50%. */ midline?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: 14 }}>
      {bars.map((b) => (
        <View key={b.label} accessible accessibilityLabel={`${b.label}: ${b.value}`}>
          <View style={styles.row}>
            <Text style={[t.type.body, { flex: 1 }]}>{b.label}</Text>
            <Text style={[t.type.bodyStrong, { fontVariant: ['tabular-nums'] }]}>{b.value}</Text>
          </View>
          <View style={[styles.track, { backgroundColor: t.color.surfaceAlt }]}>
            <View
              style={[
                styles.fill,
                { width: `${Math.round(Math.min(1, Math.max(0, b.share)) * 100)}%`, backgroundColor: b.side === 'opp' ? t.color.opp : t.color.me, borderColor: t.color.text },
              ]}
            />
            {midline ? <View style={[styles.mid, { backgroundColor: t.color.text }]} /> : null}
          </View>
        </View>
      ))}
      {midline ? <Text style={t.type.small}>The line marks half the points.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 12, marginBottom: 6 },
  track: { height: 10, borderRadius: 4 },
  fill: { height: 10, borderTopRightRadius: 4, borderBottomRightRadius: 4, borderWidth: StyleSheet.hairlineWidth },
  mid: { position: 'absolute', left: '50%', top: -3, width: 1, height: 16 },
});
