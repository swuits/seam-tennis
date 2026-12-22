import { StyleSheet, Text, View } from 'react-native';
import { currentServer, gameDisplay, ScoreState } from '@/domain/scoring';
import { MatchFormat, Side } from '@/domain/types';
import { Flash, RollingText } from '@/components/ui/Motion';
import { useTheme } from '@/theme';

interface Props {
  state: ScoreState;
  format: MatchFormat;
  names: { me: string; opp: string };
  compact?: boolean;
  /** Overlay style for use on top of video. */
  overlay?: boolean;
}

/**
 * Broadcast-style scoreboard. Numbers roll when they change and the board flashes
 * ball-yellow when a game is won. Screen readers get one sentence, not a grid.
 */
export function Scoreboard({ state, format, names, compact, overlay }: Props) {
  const t = useTheme();
  const server = currentServer(state);
  const game = gameDisplay(state, format);
  const sets = state.sets.filter((s) => s.winner || s.me + s.opp > 0 || s === state.sets[state.sets.length - 1]);
  const gamesPlayed = state.sets.reduce((n, s) => n + s.me + s.opp, 0);

  const setsText = (side: Side): string => sets.map((s) => (s.isMatchTiebreak ? s.tiebreak?.[side] ?? 0 : s[side])).join(', ');
  const summary = state.winner
    ? `Match over. ${names[state.winner]} wins. Sets: ${names.me} ${setsText('me')}; ${names.opp} ${setsText('opp')}.`
    : `${names.me} ${setsText('me')}. ${names.opp} ${setsText('opp')}. ${state.inTiebreak ? 'Tiebreak' : 'Game'} score ${game.me} ${game.opp}${
        game.call ? `, ${game.call}` : ''
      }. ${names[server]} serving.`;

  const bg = overlay ? 'rgba(15,17,21,0.82)' : t.color.ink;
  const fg = overlay ? '#FFFFFF' : t.color.onInk;
  const size = compact ? 20 : 30;
  const lineH = Math.round(size * 1.2);

  const row = (side: Side) => (
    <View style={styles.row} key={side}>
      <View style={[styles.serveDot, { backgroundColor: server === side && !state.winner ? t.color.ball : 'transparent' }]} />
      <Text numberOfLines={1} style={[styles.name, { color: fg, fontFamily: t.fonts.bodyBold, fontSize: compact ? 14 : 17, letterSpacing: -0.2 }]}>
        {names[side]}
        {state.winner === side ? '  ✓' : ''}
      </Text>
      {sets.map((s, i) => {
        const value = s.isMatchTiebreak ? s.tiebreak?.[side] ?? 0 : s[side];
        const won = s.winner === side;
        return (
          <View key={i} style={[styles.cell, { opacity: s.winner && !won ? 0.5 : 1 }]}>
            <RollingText value={String(value)} height={lineH} style={{ color: fg, fontFamily: t.fonts.display, fontSize: size, textAlign: 'center', fontVariant: ['tabular-nums'] }} />
          </View>
        );
      })}
      {!state.winner ? (
        <View style={[styles.game, { backgroundColor: t.color.ball, minWidth: compact ? 40 : 60 }]}>
          <RollingText value={game[side]} height={lineH} style={{ color: t.color.onBall, fontFamily: t.fonts.display, fontSize: size, textAlign: 'center', fontVariant: ['tabular-nums'] }} />
        </View>
      ) : null}
    </View>
  );

  return (
    <View accessible accessibilityRole="summary" testID="scoreboard" accessibilityLabel={summary} accessibilityLiveRegion="polite">
      <Flash trigger={overlay ? 0 : gamesPlayed} color={t.color.ball}>
        <View
          style={[
            styles.board,
            {
              backgroundColor: bg,
              borderWidth: t.isHighContrast && !overlay ? 2 : 0,
              borderColor: t.color.border,
              borderRadius: compact ? 14 : 22,
              padding: compact ? 8 : 16,
            },
          ]}
        >
          {row('me')}
          <View style={[styles.divider, { backgroundColor: fg, opacity: 0.12 }]} />
          {row('opp')}
          {(game.call && !state.winner) || state.inTiebreak ? (
            <Text style={[styles.call, { color: t.color.ball, fontFamily: t.fonts.bodyBold }]}>{(state.inTiebreak ? 'Tiebreak' : game.call).toUpperCase()}</Text>
          ) : null}
        </View>
      </Flash>
    </View>
  );
}

const styles = StyleSheet.create({
  board: { width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  serveDot: { width: 9, height: 9, borderRadius: 5 },
  name: { flex: 1 },
  cell: { minWidth: 26, alignItems: 'center' },
  game: { borderRadius: 11, alignItems: 'center', paddingHorizontal: 8 },
  divider: { height: 1, marginVertical: 3 },
  call: { fontSize: 12, letterSpacing: 1.4, marginTop: 8, textAlign: 'right' },
});
