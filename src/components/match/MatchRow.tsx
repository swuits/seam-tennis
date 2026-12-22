import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { useElevation } from '@/components/ui/Screen';
import { replay, scoreLine } from '@/domain/scoring';
import { Match } from '@/domain/types';
import { useTheme } from '@/theme';

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function MatchRow({ match }: { match: Match }) {
  const t = useTheme();
  const elevation = useElevation(1);
  const { state } = replay(match.format, match.firstServer, match.points);
  const result = state.winner === 'me' ? 'W' : state.winner === 'opp' ? 'L' : match.status === 'live' ? 'LIVE' : '—';
  const badgeBg = result === 'W' ? t.color.me : result === 'L' ? t.color.opp : result === 'LIVE' ? t.color.recording : t.color.surfaceAlt;
  const badgeFg = result === 'W' ? t.color.onMe : result === 'L' ? t.color.onOpp : result === 'LIVE' ? '#fff' : t.color.text;
  const line = match.points.length ? scoreLine(state, match.format) : 'Not started';
  const spoken = `${result === 'W' ? 'Won' : result === 'L' ? 'Lost' : result === 'LIVE' ? 'In progress' : 'Unfinished'} against ${match.opponentName}, ${line}, ${formatDate(match.createdAt)}${
    match.video.length ? ', has video' : ''
  }`;
  const target = match.status === 'live' ? `/match/${match.id}/live` : `/match/${match.id}`;

  return (
    <PressableScale
      pressScale={0.98}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      onPress={() => router.push(target as never)}
      style={[styles.row, elevation, { backgroundColor: t.color.surface, minHeight: t.minTouch + 22, borderColor: t.color.border, borderWidth: t.isHighContrast ? 1 : StyleSheet.hairlineWidth }]}
    >
      <View style={[styles.badge, { backgroundColor: badgeBg }]}>
        <Text style={{ color: badgeFg, fontFamily: t.fonts.display, fontSize: result.length > 1 ? 11 : 18 }}>{result}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={t.type.bodyStrong} numberOfLines={1}>
          vs {match.opponentName}
        </Text>
        <Text style={t.type.small}>
          {formatDate(match.createdAt)}
          {match.video.length ? '  ·  ● video' : ''}
          {match.comments.length ? `  ·  ${match.comments.length} notes` : ''}
        </Text>
      </View>
      <Text style={{ fontFamily: t.fonts.display, fontSize: 17, color: t.color.text, fontVariant: ['tabular-nums'] }}>{line}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 14, marginBottom: 10 },
  badge: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
