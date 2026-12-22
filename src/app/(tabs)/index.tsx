import { useShallow } from 'zustand/react/shallow';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SeamMark } from '@/components/brand/SeamMark';
import { MatchRow } from '@/components/match/MatchRow';
import { Button } from '@/components/ui/Button';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { playStreak, weeklyProgress, winLossRecord } from '@/domain/practice';
import { selectMatches, selectSessions, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

function Meter({ label, value, pct, color }: { label: string; value: string; pct: number; color: string }) {
  const t = useTheme();
  return (
    <View
      style={{ marginBottom: 14 }}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100), text: value }}
    >
      <View style={styles.meterHead}>
        <Text style={[t.type.small, { color: t.color.onInk, opacity: 0.8 }]}>{label}</Text>
        <Text style={{ fontFamily: t.fonts.bodyBold, color: t.color.onInk }}>{value}</Text>
      </View>
      <View style={[styles.track, { backgroundColor: t.isHighContrast ? '#555' : 'rgba(255,255,255,0.14)' }]}>
        <View style={{ width: `${Math.round(pct * 100)}%`, height: '100%', backgroundColor: color, borderRadius: 4 }} />
      </View>
    </View>
  );
}

export default function Home() {
  const t = useTheme();
  const matches = useAppStore(useShallow(selectMatches));
  const sessions = useAppStore(useShallow(selectSessions));
  const goals = useAppStore((s) => s.goals);
  const myName = useAppStore((s) => s.settings.myName);

  const progress = useMemo(() => weeklyProgress(goals, matches, sessions), [goals, matches, sessions]);
  const streak = useMemo(() => playStreak(matches, sessions), [matches, sessions]);
  const record = useMemo(() => winLossRecord(matches), [matches]);
  const live = matches.find((m) => m.status === 'live' && m.points.length > 0);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';

  return (
    <Screen
      eyebrow={`${greeting}${myName ? `, ${myName}` : ''}`}
      title="Every point, kept."
      right={<SeamMark size={52} decorative />}
    >
      {live ? (
        <Card tone="alt" style={{ marginTop: 12, borderLeftWidth: 5, borderLeftColor: t.color.recording }}>
          <Text style={t.type.label}>Match in progress</Text>
          <Text style={[t.type.heading, { marginVertical: 4 }]}>vs {live.opponentName}</Text>
          <Button label="Resume match" onPress={() => router.push(`/match/${live.id}/live`)} />
        </Card>
      ) : null}

      <View style={styles.ctas}>
        <Button
          testID="start-match"
          label="Start a match"
          variant="ball"
          size="lg"
          hint="Set up scoring and recording for a new match"
          onPress={() => router.push('/match/new')}
          style={{ flex: 1 }}
        />
        <Button label="Practice" variant="secondary" size="lg" onPress={() => router.push('/practice')} style={{ flex: 1 }} />
      </View>

      <Card tone="ink" style={{ marginTop: 20, padding: 20 }}>
        <View style={styles.weekHead}>
          <Text style={[t.type.label, { color: t.color.onInk, opacity: 0.75 }]}>This week</Text>
          <Text style={{ fontFamily: t.fonts.bodyBold, color: t.color.inkAccent }} accessibilityLabel={`${streak} day streak`}>
            {streak > 0 ? `${streak}-day streak` : 'Start a streak today'}
          </Text>
        </View>
        <Meter label="Time on court" value={`${progress.minutes} / ${goals.weeklyMinutes} min`} pct={progress.minutesPct} color={t.color.inkAccent} />
        <Meter label="Matches" value={`${progress.matches} / ${goals.weeklyMatches}`} pct={progress.matchesPct} color={t.color.inkAccent} />
        <Meter
          label="1st serve in (goal)"
          value={progress.firstServePct === null ? `— / ${Math.round(goals.firstServePct * 100)}%` : `${Math.round(progress.firstServePct * 100)}% / ${Math.round(goals.firstServePct * 100)}%`}
          pct={progress.firstServePct === null ? 0 : Math.min(1, progress.firstServePct / Math.max(0.01, goals.firstServePct))}
          color={t.color.inkAccent}
        />
        <Text style={[t.type.small, { color: t.color.onInk, opacity: 0.8 }]}>
          Season record {record.wins}–{record.losses}
        </Text>
      </Card>

      <Section title="Recent matches" action={matches.length > 3 ? <Button label="See all" variant="ghost" onPress={() => router.push('/matches')} /> : undefined}>
        {matches.length === 0 ? (
          <Card>
            <Text style={t.type.bodyStrong}>No matches yet</Text>
            <Text style={[t.type.small, { marginTop: 4 }]}>
              Prop your phone on the fence or bag, start a match and play. Seam listens for the end of each point and keeps score with you.
            </Text>
          </Card>
        ) : (
          matches.slice(0, 3).map((m) => <MatchRow key={m.id} match={m} />)
        )}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  ctas: { flexDirection: 'row', gap: 12, marginTop: 20 },
  weekHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
  meterHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
});
