import { useShallow } from 'zustand/react/shallow';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MatchRow } from '@/components/match/MatchRow';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Controls';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { replay } from '@/domain/scoring';
import { headToHead } from '@/domain/stats';
import { selectMatches, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

type Filter = 'all' | 'won' | 'lost' | 'video';

export default function Matches() {
  const t = useTheme();
  const matches = useAppStore(useShallow(selectMatches));
  const opponents = useAppStore((s) => s.opponents);
  const [filter, setFilter] = useState<Filter>('all');

  const filtered = useMemo(
    () =>
      matches.filter((m) => {
        if (filter === 'video') return m.video.length > 0;
        if (filter === 'all') return true;
        const w = replay(m.format, m.firstServer, m.points).state.winner;
        return filter === 'won' ? w === 'me' : w === 'opp';
      }),
    [matches, filter],
  );

  const rivals = useMemo(
    () =>
      Object.values(opponents)
        .map((o) => ({ o, h: headToHead(matches.filter((m) => m.opponentId === o.id)) }))
        .filter((x) => x.h.played > 0)
        .sort((a, b) => b.h.played - a.h.played)
        .slice(0, 8),
    [opponents, matches],
  );

  return (
    <Screen title="Matches" right={<Button label="New" variant="ball" onPress={() => router.push('/match/new')} />}>
      {rivals.length ? (
        <Section title="Head to head">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {rivals.map(({ o, h }) => (
              <Pressable
                key={o.id}
                accessibilityRole="button"
                accessibilityLabel={`${o.name}: ${h.wins} wins, ${h.losses} losses. Open head to head.`}
                onPress={() => router.push(`/opponent/${o.id}`)}
                style={[styles.rival, { backgroundColor: t.color.surface, borderColor: t.color.border }]}
              >
                <Text style={t.type.bodyStrong} numberOfLines={1}>
                  {o.name}
                </Text>
                <Text style={{ fontFamily: t.fonts.display, fontSize: 26, color: t.color.text }}>
                  {h.wins}–{h.losses}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </Section>
      ) : null}

      <View style={[styles.filters, { marginTop: 20 }]}>
        {(['all', 'won', 'lost', 'video'] as Filter[]).map((f) => (
          <Chip key={f} label={f === 'video' ? 'With video' : f[0].toUpperCase() + f.slice(1)} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>

      {filtered.length === 0 ? (
        <Card>
          <Text style={t.type.body}>{matches.length ? 'No matches match that filter.' : 'Your matches will show up here.'}</Text>
        </Card>
      ) : (
        filtered.map((m) => <MatchRow key={m.id} match={m} />)
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap' },
  rival: { borderRadius: 18, padding: 14, minWidth: 120, borderWidth: 1 },
});
