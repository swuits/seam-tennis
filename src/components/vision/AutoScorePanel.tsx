import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { autoScore, compareWithScored, describeMethod, REVIEW_BELOW } from '@/domain/autoscore';
import { replacePoints, updatePoint } from '@/domain/matchOps';
import { replay, scoreLine } from '@/domain/scoring';
import { Match } from '@/domain/types';
import { formatClock } from '@/domain/video';
import { VisionResult } from '@/domain/vision';
import { buzz } from '@/lib/feedback';
import { newId } from '@/lib/id';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

/**
 * "Score from video": Seam decides who won each point. With no score yet it proposes the
 * whole match; with your own score it shows where it disagrees, one tap to accept.
 */
export function AutoScorePanel({ match, result }: { match: Match; result: VisionResult }) {
  const t = useTheme();
  const [applied, setApplied] = useState(false);
  const names = { me: match.myName, opp: match.opponentName };
  const scoredByYou = match.points.filter((p) => !p.auto).length > 0;

  const proposal = useMemo(() => {
    const timed = match.points.filter((p) => p.startT !== undefined && p.endT !== undefined);
    // Your own timed points give the best rally windows; otherwise detect them from audio.
    const windows = scoredByYou && timed.length ? timed.map((p) => ({ startT: p.startT as number, endT: p.endT as number })) : undefined;
    return autoScore({ format: match.format, firstServer: match.firstServer, windows }, result, () => newId());
  }, [match.points, match.format, match.firstServer, result, scoredByYou]);

  const comparison = useMemo(() => (scoredByYou ? compareWithScored(match.points, proposal.points) : null), [scoredByYou, match.points, proposal.points]);

  if (proposal.points.length === 0) {
    return <Text style={t.type.small}>Seam couldn’t find any rallies to score in this video.</Text>;
  }

  const go = (time?: number): void => {
    router.push({ pathname: '/match/[id]/review', params: { id: match.id, t: String(Math.max(0, (time ?? 0) - 1)) } });
  };

  // ---- You scored the match: show disagreements --------------------------------------
  if (comparison) {
    const pct = comparison.checked ? Math.round((comparison.agree / comparison.checked) * 100) : null;
    return (
      <View style={{ gap: 10 }}>
        <Text style={t.type.heading}>Second opinion</Text>
        <Text style={t.type.body} accessibilityLiveRegion="polite">
          {comparison.checked === 0
            ? 'Not enough was seen to check your score.'
            : `Seam agrees with ${comparison.agree} of the ${comparison.checked} points it could judge${pct !== null ? ` (${pct}%)` : ''}.`}
        </Text>
        {comparison.disagreements.map((d) => {
          const p = match.points[d.pointIndex];
          const winner = names[d.seam];
          const loser = names[d.seam === 'me' ? 'opp' : 'me'];
          return (
            <View key={p.id} style={[styles.row, { borderColor: t.color.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={t.type.bodyStrong}>
                  Point {d.pointIndex + 1} · you gave it to {names[d.yours]}
                </Text>
                <Text style={t.type.small}>
                  Seam: {describeMethod(d.method as never, winner, loser)} ({Math.round(d.confidence * 100)}% sure)
                </Text>
              </View>
              <View style={{ gap: 6 }}>
                <Button label="Watch" variant="secondary" onPress={() => go(p.startT)} />
                <Button
                  label={`Give to ${winner}`}
                  variant="ghost"
                  onPress={() => {
                    useAppStore.getState().mutateMatch(match.id, (m) => updatePoint(m, p.id, { winner: d.seam }));
                    buzz('select');
                  }}
                />
              </View>
            </View>
          );
        })}
      </View>
    );
  }

  // ---- No score yet: propose the whole match ------------------------------------------
  const preview = replay(match.format, match.firstServer, proposal.points).state;
  const review = proposal.needsReview.length;
  const alreadyAuto = match.points.length > 0 && match.points.every((p) => p.auto);
  const shaky = match.points.filter((p) => p.auto && p.auto.confidence < REVIEW_BELOW);

  if (alreadyAuto || applied) {
    return (
      <View style={{ gap: 8 }}>
        <Text style={t.type.heading}>Scored from video</Text>
        <Text style={t.type.body}>
          {shaky.length === 0 ? 'Every point was clear-cut.' : `${shaky.length} point${shaky.length === 1 ? '' : 's'} could use a quick look:`}
        </Text>
        {shaky.slice(0, 10).map((p) => (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityLabel={`Point ${match.points.indexOf(p) + 1} at ${formatClock(p.startT ?? 0)}, given to ${names[p.winner]}. Watch it.`}
            onPress={() => go(p.startT)}
            style={[styles.check, { borderBottomColor: t.color.border, minHeight: t.minTouch }]}
          >
            <Text style={[t.type.body, { flex: 1 }]}>
              Point {match.points.indexOf(p) + 1} → {names[p.winner]}
            </Text>
            <Text style={t.type.small}>{formatClock(p.startT ?? 0)} ›</Text>
          </Pressable>
        ))}
        <Text style={t.type.small}>Fix any point from the list below the stats; the score updates instantly.</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <Text style={t.type.heading}>Score from video</Text>
      <Text style={t.type.body}>
        Seam found {proposal.points.length} {proposal.points.length === 1 ? 'point' : 'points'} and decided who won {proposal.points.length === 1 ? 'it' : 'each one'}
        {review ? `. ${review} ${review === 1 ? 'needs' : 'need'} a quick check.` : ', all clear-cut.'}
      </Text>
      <View style={[styles.preview, { backgroundColor: t.color.surfaceAlt }]} accessible accessibilityLabel={`Resulting score ${scoreLine(preview, match.format)}`}>
        <Text style={t.type.label}>Resulting score</Text>
        <Text style={{ ...t.fonts.display, fontSize: 22, color: t.color.text, fontVariant: ['tabular-nums'] }}>{scoreLine(preview, match.format)}</Text>
        <Text style={t.type.small}>
          {proposal.broadcast
            ? `Read from the TV scoreboard${proposal.broadcast.names ? ` (${proposal.broadcast.names.join(' v ')})` : ''}, point by point${proposal.broadcast.complete ? '' : '. The video ends before the match does'}.`
            : `You started at the ${proposal.myStartEnd === 'near' ? 'camera' : 'far'} end (worked out from the first serve).`}
        </Text>
      </View>
      <Button
        label={match.points.length ? 'Replace my score with this' : 'Use this score'}
        onPress={() => {
          useAppStore.getState().mutateMatch(match.id, (m) => replacePoints(m, proposal.points));
          setApplied(true);
          buzz('game');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 12, alignItems: 'center' },
  preview: { borderRadius: 16, padding: 14, gap: 4 },
  check: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
});
