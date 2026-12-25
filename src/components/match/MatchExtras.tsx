/** Match-summary cards: stamps earned, court conditions, and clutch play. */
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stamp } from '@/components/tennis/Stamp';
import { Card, Rows } from '@/components/ui/Screen';
import { Eyebrow, Numeral } from '@/components/ui/Type';
import { ClutchStats, describeClutch } from '@/domain/clutch';
import { StampId } from '@/domain/lore';
import { formatPct, Ratio } from '@/domain/stats';
import { Conditions } from '@/domain/types';
import { compass, heatNote, sky, windNote } from '@/domain/weather';
import { InkTheme, useTheme } from '@/theme';

export function StampsRow({ ids }: { ids: StampId[] }) {
  if (!ids.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stamps}>
      {ids.map((id) => (
        <Stamp key={id} id={id} />
      ))}
    </ScrollView>
  );
}

export const ConditionsCard = ({ c }: { c: Conditions }) => (
  <InkTheme ink="sky">
    <ConditionsBody c={c} />
  </InkTheme>
);

function ConditionsBody({ c }: { c: Conditions }) {
  const t = useTheme();
  const heat = heatNote(c.tempC);
  return (
    <Card>
      <View style={styles.condRow}>
        <View>
          <Eyebrow>Temperature</Eyebrow>
          <Numeral value={String(c.tempC)} unit="°C" size={34} />
        </View>
        <View>
          <Eyebrow>Wind</Eyebrow>
          <Numeral value={String(c.windKmh)} unit={` km/h ${compass(c.windDeg)}`} size={34} />
        </View>
        <View style={[styles.arrow, { borderColor: t.color.text }]} accessible accessibilityLabel={`Wind from the ${compass(c.windDeg)}`}>
          <Text style={{ fontSize: 20, color: t.color.text, transform: [{ rotate: `${(c.windDeg + 180) % 360}deg` }] }}>↑</Text>
        </View>
      </View>
      <Text style={[t.type.small, { marginTop: 10 }]}>
        {sky(c.code)}
        {c.gustKmh ? `, gusts ${c.gustKmh} km/h` : ''}
        {c.humidity !== undefined ? `, ${c.humidity}% humidity` : ''}. {windNote(c)}
        {heat ? ` ${heat}` : ''}
      </Text>
    </Card>
  );
}

function Line({ label, r }: { label: string; r: Ratio }) {
  const t = useTheme();
  if (!r.total) return null;
  return (
    <View style={styles.line} accessible accessibilityLabel={`${label}: ${r.made} of ${r.total}`}>
      <Text style={[t.type.body, { flex: 1 }]}>{label}</Text>
      <Text style={[t.type.bodyStrong, { fontVariant: ['tabular-nums'] }]}>
        {formatPct(r)} <Text style={{ color: t.color.textMuted, ...t.fonts.body }}>({r.made}/{r.total})</Text>
      </Text>
    </View>
  );
}

export const ClutchCard = ({ c }: { c: ClutchStats }) => (
  <InkTheme ink="pink">
    <ClutchBody c={c} />
  </InkTheme>
);

function ClutchBody({ c }: { c: ClutchStats }) {
  const t = useTheme();
  const idx = c.clutchIndex;
  return (
    <Card>
      <View style={styles.condRow}>
        <View style={{ flex: 1 }}>
          <Eyebrow>Clutch index</Eyebrow>
          <Numeral value={idx === null ? '—' : `${idx > 0 ? '+' : ''}${idx}`} unit={idx === null ? '' : ' pts'} size={40} />
        </View>
        <Text style={[t.type.small, { flex: 1.4 }]}>{describeClutch(idx, c.verdict)}</Text>
      </View>
      <View style={{ marginTop: 8 }}>
        <Rows>
          {(
            [
              ['Pressure points', c.pressurePoints],
              ['Deuce points', c.deucePoints],
              ['Tiebreak points', c.tiebreakPoints],
              ['Set points converted', c.setPointsConverted],
              ['Set points saved', c.setPointsSaved],
              ['Match points saved', c.matchPointsSaved],
              ['Bounce-back after a lost point', c.bounceBack],
            ] as [string, Ratio][]
          )
            .filter(([, r]) => r.total > 0)
            .map(([label, r]) => (
              <Line key={label} label={label} r={r} />
            ))}
        </Rows>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stamps: { gap: 14, paddingVertical: 8, paddingHorizontal: 4 },
  condRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  arrow: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11 },
});
