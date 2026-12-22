import { StyleSheet, Text, View } from 'react-native';
import { currentServer, gameDisplay, ScoreState } from '@/domain/scoring';
import { MatchFormat, Side } from '@/domain/types';
import { useTheme } from '@/theme';

interface Props {
  state: ScoreState;
  format: MatchFormat;
  names: { me: string; opp: string };
  compact?: boolean;
  /** Overlay style for use on top of video. */
  overlay?: boolean;
}

/** Broadcast-style scoreboard. Screen readers get one sentence instead of a grid of numbers. */
export function Scoreboard({ state, format, names, compact, overlay }: Props) {
  const t = useTheme();
  const server = currentServer(state);
  const game = gameDisplay(state, format);
  const sets = state.sets.filter((s) => s.winner || s.me + s.opp > 0 || s === state.sets[state.sets.length - 1]);

  const setsText = (side: Side): string => sets.map((s) => (s.isMatchTiebreak ? s.tiebreak?.[side] ?? 0 : s[side])).join(', ');
  const summary = state.winner
    ? `Match over. ${names[state.winner]} wins. Sets: ${names.me} ${setsText('me')}; ${names.opp} ${setsText('opp')}.`
    : `${names.me} ${setsText('me')}. ${names.opp} ${setsText('opp')}. ${state.inTiebreak ? 'Tiebreak' : 'Game'} score ${game.me} ${game.opp}${
        game.call ? `, ${game.call}` : ''
      }. ${names[server]} serving.`;

  const bg = overlay ? 'rgba(13,21,28,0.86)' : t.color.ink;
  const fg = overlay ? '#F1EEE6' : t.color.onInk;
  const size = compact ? 20 : 30;

  const row = (side: Side) => (
    <View style={styles.row} key={side}>
      <View style={[styles.serveDot, { backgroundColor: server === side && !state.winner ? t.color.ball : 'transparent' }]} />
      <Text numberOfLines={1} style={[styles.name, { color: fg, fontFamily: t.fonts.bodyBold, fontSize: compact ? 14 : 17 }]}>
        {names[side]}
        {state.winner === side ? '  ✓' : ''}
      </Text>
      {sets.map((s, i) => {
        const value = s.isMatchTiebreak ? s.tiebreak?.[side] ?? 0 : s[side];
        const won = s.winner === side;
        return (
          <Text key={i} style={[styles.cell, { color: fg, opacity: s.winner && !won ? 0.55 : 1, fontFamily: t.fonts.display, fontSize: size }]}>
            {value}
          </Text>
        );
      })}
      {!state.winner ? (
        <View style={[styles.game, { backgroundColor: t.color.ball, minWidth: compact ? 40 : 58 }]}>
          <Text style={{ color: t.color.onBall, fontFamily: t.fonts.display, fontSize: size, fontVariant: ['tabular-nums'] }}>{game[side]}</Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <View
      accessible
      accessibilityRole="summary"
      testID="scoreboard"
      accessibilityLabel={summary}
      accessibilityLiveRegion="polite"
      style={[styles.board, { backgroundColor: bg, borderWidth: t.isHighContrast && !overlay ? 2 : 0, borderColor: t.color.border, borderRadius: compact ? 12 : 20, padding: compact ? 8 : 14 }]}
    >
      {row('me')}
      <View style={[styles.divider, { backgroundColor: fg, opacity: 0.15 }]} />
      {row('opp')}
      {game.call && !state.winner ? (
        <Text style={[styles.call, { color: t.color.ball, fontFamily: t.fonts.bodyBold }]}>{game.call.toUpperCase()}</Text>
      ) : null}
      {state.inTiebreak ? <Text style={[styles.call, { color: t.color.ball, fontFamily: t.fonts.bodyBold }]}>TIEBREAK</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  board: { width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  serveDot: { width: 10, height: 10, borderRadius: 5 },
  name: { flex: 1 },
  cell: { minWidth: 26, textAlign: 'center', fontVariant: ['tabular-nums'] },
  game: { borderRadius: 10, alignItems: 'center', paddingHorizontal: 8, paddingVertical: 2 },
  divider: { height: 1, marginVertical: 2 },
  call: { fontSize: 12, letterSpacing: 1.4, marginTop: 6, textAlign: 'right' },
});
