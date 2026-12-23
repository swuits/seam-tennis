/**
 * A match as a ticket: date and court on the face, the result on the right, and a tear-off
 * stub whose barcode is the match itself (one bar per point; tall = yours).
 */
import { router } from 'expo-router';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { Barcode, Ticket } from '@/components/tennis/Ticket';
import { SURFACES } from '@/domain/lore';
import { replay, scoreLine } from '@/domain/scoring';
import { Match } from '@/domain/types';
import { conditionsLine } from '@/domain/weather';
import { useTheme } from '@/theme';

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function MatchRow({ match, compact }: { match: Match; compact?: boolean }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const { state } = replay(match.format, match.firstServer, match.points);
  const result = state.winner === 'me' ? 'Won' : state.winner === 'opp' ? 'Lost' : match.status === 'live' ? 'Live' : 'Unfinished';
  const line = match.points.length ? scoreLine(state, match.format) : 'Not started';
  const surface = match.surface ? SURFACES[match.surface] : null;
  const spoken = `${result === 'Live' ? 'In progress' : result} against ${match.opponentName}, ${line}, ${formatDate(match.createdAt)}${surface ? `, ${surface.label}` : ''}${
    match.video.length ? ', has video' : ''
  }`;
  const target = match.status === 'live' ? `/match/${match.id}/live` : `/match/${match.id}`;
  const chip =
    result === 'Won'
      ? { bg: t.color.primary, fg: t.color.onPrimary, border: t.color.primary }
      : result === 'Live'
        ? { bg: t.color.recording, fg: '#FFFFFF', border: t.color.recording }
        : { bg: 'transparent', fg: t.color.textMuted, border: t.color.hairline };
  const meta = [formatDate(match.createdAt), surface?.label, match.location].filter(Boolean).join('  ·  ');
  const stubWidth = Math.min(width, 760) - 40 - 36 - 110;

  return (
    <PressableScale pressScale={0.985} accessibilityRole="button" accessibilityLabel={spoken} onPress={() => router.push(target as never)}>
      <Ticket
        accent={surface?.color}
        stub={
          compact || match.points.length < 4 ? undefined : (
            <View style={styles.stub} importantForAccessibility="no-hide-descendants">
              <Barcode points={match.points} width={Math.max(80, stubWidth)} height={22} />
              <Text style={[styles.stubText, { color: t.color.textMuted, fontFamily: t.fonts.bodyMedium }]} numberOfLines={1}>
                {match.points.length} pts{match.video.length ? '  ·  ● video' : ''}
              </Text>
            </View>
          )
        }
      >
        <View style={styles.top}>
          <Text style={[t.type.label, { flex: 1 }]} numberOfLines={1}>
            {meta}
          </Text>
          <View style={[styles.chip, { backgroundColor: chip.bg, borderColor: chip.border }]}>
            <Text style={[styles.chipText, { color: chip.fg, fontFamily: t.fonts.bodyBold }]}>{result}</Text>
          </View>
        </View>
        <View style={styles.main}>
          <Text style={[t.type.serifTitle, { flex: 1 }]} numberOfLines={1}>
            vs {match.opponentName}
          </Text>
          <Text style={[styles.score, { color: t.color.text, fontFamily: t.fonts.displayMedium }]}>{line}</Text>
        </View>
        {match.conditions ? (
          <Text style={[t.type.small, { marginTop: 2, fontSize: 13 }]} numberOfLines={1}>
            {conditionsLine(match.conditions)}
          </Text>
        ) : null}
      </Ticket>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  chip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { fontSize: 12, letterSpacing: 0.1 },
  main: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  score: { fontSize: 17, fontVariant: ['tabular-nums'], letterSpacing: -0.2 },
  stub: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  stubText: { fontSize: 11, letterSpacing: 0.3 },
});
