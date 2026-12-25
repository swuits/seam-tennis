import { useShallow } from 'zustand/react/shallow';
import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { Takeaways } from '@/components/analytics/Takeaways';
import { MatchRow } from '@/components/match/MatchRow';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { computeStats, formatPct, headToHead, Ratio } from '@/domain/stats';
import { useGameAnalysis } from '@/features/analytics/useMatchAnalysis';
import { selectMatches, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { displayLine } from '@/theme/tokens';
import { computeRating, matchupNote, START_RATING } from '@/domain/rating';
import { Eyebrow, Numeral } from '@/components/ui/Type';

const sum = (rs: Ratio[]): Ratio => rs.reduce((a, r) => ({ made: a.made + r.made, total: a.total + r.total }), { made: 0, total: 0 });

export default function Opponent() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const opponent = useAppStore((s) => s.opponents[id]);
  const all = useAppStore(useShallow(selectMatches));
  const matches = useMemo(() => all.filter((m) => m.opponentId === id), [all, id]);
  const h = useMemo(() => headToHead(matches), [matches]);
  const stats = useMemo(() => matches.map((m) => computeStats(m)), [matches]);
  const game = useGameAnalysis(matches, opponent?.name);
  const rating = useMemo(() => computeRating(all), [all]);
  const theirs = rating.opponents[id] ?? START_RATING;

  if (!opponent) return <Screen title="Not found">{null}</Screen>;
  const rows = [
    { label: 'Points won', me: sum(stats.map((s) => ({ made: s.me.pointsWon, total: s.totalPoints }))) },
    { label: '1st serve in', me: sum(stats.map((s) => s.me.firstServeIn)) },
    { label: 'Return points won', me: sum(stats.map((s) => s.me.returnPointsWon)) },
    { label: 'Break points won', me: sum(stats.map((s) => s.me.breakPointsWon)) },
    { label: 'Break points saved', me: sum(stats.map((s) => s.me.breakPointsSaved)) },
  ];

  return (
    <Screen eyebrow="Head to head" title={opponent.name}>
      <Card tone="ink" style={{ marginTop: 12, padding: 20 }}>
        <Text style={[t.type.label, { color: t.color.onInk, opacity: 0.75 }]}>Your record</Text>
        <Text accessibilityLabel={`${h.wins} wins, ${h.losses} losses`} style={{ ...t.fonts.title, fontSize: 72, lineHeight: displayLine(72), letterSpacing: -1.5, color: t.color.inkAccent }}>
          {h.wins}–{h.losses}
        </Text>
        <Text style={[t.type.small, { color: t.color.onInk, opacity: 0.85 }]}>
          Sets {h.setsWon}–{h.setsLost} · {h.played} finished match{h.played === 1 ? '' : 'es'}
        </Text>
      </Card>

      <Card style={{ marginTop: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <View accessible accessibilityLabel={`Your rating ${rating.rating}`}>
            <Eyebrow>You</Eyebrow>
            <Numeral value={rating.rating.toLocaleString()} size={30} />
          </View>
          <View accessible accessibilityLabel={`${opponent.name}'s rating ${theirs}`} style={{ alignItems: 'flex-end' }}>
            <Eyebrow>{opponent.name}</Eyebrow>
            <Numeral value={theirs.toLocaleString()} size={30} />
          </View>
        </View>
        <Text style={[t.type.small, { marginTop: 8 }]}>{matchupNote(rating.rating, theirs)}</Text>
      </Card>

      <Section eyebrow="Against them" title="Your numbers">
        {rows.map((r) => (
          <View key={r.label} accessible accessibilityLabel={`${r.label}: ${formatPct(r.me)}`} style={{ flexDirection: 'row', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.color.hairline }}>
            <Text style={[t.type.body, { flex: 1 }]}>{r.label}</Text>
            <Text style={t.type.bodyStrong}>
              {formatPct(r.me)} <Text style={t.type.small}>({r.me.made}/{r.me.total})</Text>
            </Text>
          </View>
        ))}
      </Section>

      {game.used ? (
        <Section title={`Takeaways against ${opponent.name}`}>
          <Takeaways insights={game.insights} empty="Nothing stands out beyond luck in your matches so far." limit={3} />
        </Section>
      ) : null}

      <Section title="Matches">
        {matches.map((m) => (
          <MatchRow key={m.id} match={m} />
        ))}
      </Section>
    </Screen>
  );
}
