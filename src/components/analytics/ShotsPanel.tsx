/** What the video shows about one player at a time, or an honest reason why it shows nothing. */
import { useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Segmented } from '@/components/ui/Controls';
import { Card, Rows } from '@/components/ui/Screen';
import { CourtMap } from '@/components/vision/CourtMap';
import { Evidence } from '@/domain/analytics/evidence';
import { MetricId } from '@/domain/analytics/glossary';
import { MatchShots, ServeDirection, summariseShots } from '@/domain/analytics/shots';
import { formatPct, Ratio } from '@/domain/stats';
import { Side } from '@/domain/types';
import { useTheme } from '@/theme';
import { ExplainRow } from './Explain';

const DIRECTIONS: [ServeDirection, string][] = [
  ['wide', 'wide'],
  ['body', 'body'],
  ['T', 'T'],
];

const counted = (r: Ratio): string => (r.total ? `${formatPct(r)} (${r.made} of ${r.total})` : '—');
const speed = (kmh: number | null): string => (kmh === null ? 'Too few to say' : `${Math.round(kmh)} km/h`);

/** Why there are no per-player shots, in words the player can act on. */
export function whyNoShots(q: MatchShots['quality']): string {
  if (q.pointsTimed === 0) return 'The points in this match aren’t lined up with the video yet, so Seam can’t tell which shots belong to which point.';
  return `Seam couldn’t tell which player was at which end: too few serves were seen clearly (${q.endVotes.agree + q.endVotes.disagree} in ${q.pointsTimed} points). Rather than guess, it leaves shot numbers out. A phone fixed high behind the baseline, with all four corners in view, works best.`;
}

export function ShotsPanel({ video, evidence, names }: { video: MatchShots; evidence: Evidence; names: Record<Side, string> }) {
  const t = useTheme();
  const [side, setSide] = useState<Side>('me');
  const { width } = useWindowDimensions();
  const { quality, shots } = video;
  if (!quality.endsKnown) {
    return (
      <Card>
        <Text style={t.type.body}>{whyNoShots(quality)}</Text>
      </Card>
    );
  }
  const s = summariseShots(shots, side);
  const e = evidence[side];
  const pattern = (court: 'deuce' | 'ad'): string => {
    const c = e.serveDirection[court];
    return c.wide + c.body + c.T ? DIRECTIONS.map(([k, name]) => `${c[k]} ${name}`).join(' · ') : '—';
  };
  const rows: [MetricId, string, string][] = [
    ['serveSpeed', 'Typical serve', speed(s.serveKmh)],
    ['serveSpeed', 'Fastest serve', speed(s.topServeKmh)],
    ['serveDirection', 'Serves, deuce side', pattern('deuce')],
    ['serveDirection', 'Serves, ad side', pattern('ad')],
    ['shotSpeed', 'Typical rally ball', speed(s.rallyKmh)],
    ['depth', 'Rally balls landing deep', counted(e.deep)],
    ['misses', 'Misses that went long', counted(e.missedLong)],
  ];
  // Drawn as if this player hit every ball from the bottom of the picture.
  const placed = shots.filter((x) => x.by === side).map((x) => ({ x: x.acrossM, y: -x.depthM, call: x.call.call, kind: x.kind }));
  return (
    <Card>
      <Segmented
        label="Player"
        value={side}
        onChange={setSide}
        options={[
          { value: 'me' as Side, label: names.me },
          { value: 'opp' as Side, label: names.opp },
        ]}
      />
      <View style={{ marginTop: 8 }}>
        <Rows>
          {rows.map(([metric, label, value]) => (
            <ExplainRow key={label} metric={metric} label={`${label}: ${value}`}>
              <View style={styles.row}>
                <Text style={[t.type.body, { flexShrink: 1 }]}>{label}</Text>
                <Text style={[t.type.bodyStrong, styles.value]}>{value}</Text>
              </View>
            </ExplainRow>
          ))}
        </Rows>
      </View>
      <Text style={[t.type.label, { marginTop: 14, marginBottom: 8 }]}>Where {names[side]}’s shots landed</Text>
      <CourtMap bounces={placed} width={Math.min(width - 80, 280)} />
      <Text style={[t.type.small, { marginTop: 10 }]}>
        {names[side]} is hitting from the bottom. Squares are serves, circles rally balls. Yellow landed in, red out, and rings were too close to call. Seam placed {quality.used} of {quality.bounces} bounces, in{' '}
        {quality.pointsSeen} of {quality.pointsTimed} points.
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 10 },
  value: { flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
