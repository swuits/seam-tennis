import { StyleSheet, Text, View } from 'react-native';
import { formatPct, MatchStats, pct, Ratio } from '@/domain/stats';
import { useTheme } from '@/theme';

interface Row {
  label: string;
  me: string;
  opp: string;
  /** 0..1 share for "me" used for the bar; null hides the bar. */
  share: number | null;
}

const ratioRow = (label: string, me: Ratio, opp: Ratio): Row => {
  const a = pct(me);
  const b = pct(opp);
  return {
    label,
    me: `${formatPct(me)}${me.total ? ` (${me.made}/${me.total})` : ''}`,
    opp: `${formatPct(opp)}${opp.total ? ` (${opp.made}/${opp.total})` : ''}`,
    share: a === null && b === null ? null : (a ?? 0) + (b ?? 0) === 0 ? 0.5 : (a ?? 0) / ((a ?? 0) + (b ?? 0)),
  };
};

const countRow = (label: string, me: number, opp: number): Row => ({
  label,
  me: String(me),
  opp: String(opp),
  share: me + opp === 0 ? null : me / (me + opp),
});

export function StatsTable({ stats, names }: { stats: MatchStats; names: { me: string; opp: string } }) {
  const t = useTheme();
  const { me, opp } = stats;
  const rows: Row[] = [
    countRow('Points won', me.pointsWon, opp.pointsWon),
    countRow('Aces', me.aces, opp.aces),
    countRow('Double faults', me.doubleFaults, opp.doubleFaults),
    ratioRow('1st serve in', me.firstServeIn, opp.firstServeIn),
    ratioRow('1st serve pts won', me.firstServePointsWon, opp.firstServePointsWon),
    ratioRow('2nd serve pts won', me.secondServePointsWon, opp.secondServePointsWon),
    ratioRow('Return pts won', me.returnPointsWon, opp.returnPointsWon),
    ratioRow('Break points won', me.breakPointsWon, opp.breakPointsWon),
    countRow('Winners', me.winners, opp.winners),
    countRow('Unforced errors', me.unforcedErrors, opp.unforcedErrors),
    countRow('Forced errors', me.forcedErrors, opp.forcedErrors),
    countRow('Longest point streak', me.longestStreak, opp.longestStreak),
  ];

  return (
    <View>
      <View style={styles.head}>
        <Text style={[t.type.label, { color: t.color.text, flex: 1 }]}><Text style={{ color: t.isHighContrast ? t.color.me : t.color.text }}>● </Text>{names.me}</Text>
        <Text style={[t.type.label, { color: t.color.text, flex: 1, textAlign: 'right' }]}>{names.opp}<Text style={{ color: t.color.opp }}> ●</Text></Text>
      </View>
      {rows.map((r) => (
        <View
          key={r.label}
          accessible
          accessibilityLabel={`${r.label}: ${names.me} ${r.me}, ${names.opp} ${r.opp}`}
          style={[styles.row, { borderBottomColor: t.color.border }]}
        >
          <View style={styles.values}>
            <Text style={[t.type.bodyStrong, styles.val]}>{r.me}</Text>
            <Text style={[t.type.small, styles.label]}>{r.label}</Text>
            <Text style={[t.type.bodyStrong, styles.val, { textAlign: 'right' }]}>{r.opp}</Text>
          </View>
          {r.share !== null ? (
            <View style={[styles.bar, { backgroundColor: t.color.opp }]}>
              <View style={{ width: `${Math.round(r.share * 100)}%`, backgroundColor: t.color.me, height: '100%' }} />
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', marginBottom: 6 },
  row: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  values: { flexDirection: 'row', alignItems: 'center' },
  val: { flex: 1, fontVariant: ['tabular-nums'] },
  label: { flex: 1.4, textAlign: 'center' },
  bar: { height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 6, flexDirection: 'row' },
});
