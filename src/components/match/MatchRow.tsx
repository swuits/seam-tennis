/** A match as a line in a list: its poster in miniature, who and how it went. */
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { MatchPoster } from '@/components/poster/MatchPoster';
import { PressableScale } from '@/components/ui/PressableScale';
import { POSTER, resultOf } from '@/domain/posterArt';
import { SURFACES } from '@/domain/lore';
import { replay, scoreLine } from '@/domain/scoring';
import { Match } from '@/domain/types';
import { useTheme } from '@/theme';

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

const RESULT = { won: 'Won', lost: 'Lost', live: 'Live', unfinished: 'Unfinished' } as const;
const THUMB = 62;

/** What a screen reader says for a match, wherever it is shown. */
export function spokenMatch(match: Match): string {
  const { state } = replay(match.format, match.firstServer, match.points);
  const result = resultOf(match);
  const line = match.points.length ? scoreLine(state, match.format) : 'Not started';
  return `${result === 'live' ? 'In progress' : RESULT[result]} against ${match.opponentName}, ${line}, ${formatDate(match.createdAt)}${match.surface ? `, ${SURFACES[match.surface].label}` : ''}${match.video.length ? ', has video' : ''}`;
}

export const openMatch = (match: Match): void =>
  router.push(resultOf(match) === 'live' ? `/match/${match.id}/live` : `/match/${match.id}`);

export function MatchRow({ match }: { match: Match; compact?: boolean }) {
  const t = useTheme();
  const { state } = replay(match.format, match.firstServer, match.points);
  const result = resultOf(match);
  const surface = match.surface ? SURFACES[match.surface].label : null;
  return (
    <PressableScale pressScale={0.985} accessibilityRole="button" accessibilityLabel={spokenMatch(match)} onPress={() => openMatch(match)} style={[styles.row, { borderColor: t.color.hairline }]}>
      <View style={{ width: THUMB, height: (THUMB * POSTER.height) / POSTER.width }}>
        <MatchPoster match={match} width={THUMB} />
      </View>
      <View style={styles.text}>
        <Text style={t.type.cardTitle} numberOfLines={1}>
          {match.points.length ? scoreLine(state, match.format).replace(/(\d)-(\d)/g, '$1–$2') : 'Not started'}
        </Text>
        <Text style={[t.type.body, { marginTop: 2 }]} numberOfLines={1}>
          <Text style={{ ...t.fonts.bodyBold, color: result === 'live' ? t.color.danger : t.color.text }}>{RESULT[result]}</Text> v {match.opponentName}
        </Text>
        <Text style={t.type.small} numberOfLines={1}>
          {[formatDate(match.createdAt), surface, match.video.length ? 'video' : null].filter(Boolean).join(', ')}
        </Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 16, alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1 },
  text: { flex: 1 },
});
