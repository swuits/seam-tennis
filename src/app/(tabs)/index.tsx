import { useShallow } from 'zustand/react/shallow';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CourtLines } from '@/components/brand/CourtLines';
import { SeamMark } from '@/components/brand/SeamMark';
import { MatchRow } from '@/components/match/MatchRow';
import { Button } from '@/components/ui/Button';
import { GrowBar, PulseDot, Rise } from '@/components/ui/Motion';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { playStreak, weeklyProgress, winLossRecord } from '@/domain/practice';
import { selectMatches, selectSessions, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { serifLine } from '@/theme/tokens';

function Meter({ label, value, pct }: { label: string; value: string; pct: number }) {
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
        <Text style={[t.type.small, { color: t.color.onBall }]}>{label}</Text>
        <Text style={{ fontFamily: t.fonts.bodyBold, color: t.color.onBall, fontVariant: ['tabular-nums'] }}>{value}</Text>
      </View>
      <GrowBar pct={pct} color={t.color.onBall} track="rgba(15,17,21,0.14)" />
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
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const serveGoal = Math.round(goals.firstServePct * 100);

  return (
    <Screen eyebrow={`${greeting}${myName ? `, ${myName}` : ''}`} title={
        <>
          Every point, <Text style={{ fontFamily: t.fonts.serifItalic }}>kept.</Text>
        </>
      } right={<SeamMark size={56} decorative />}>
      {live ? (
        <Rise index={0}>
          <Card style={{ marginTop: 16 }}>
            <View style={styles.liveHead}>
              <PulseDot color={t.color.recording} active />
              <Text style={[t.type.label, { color: t.color.text }]}>Match in progress</Text>
            </View>
            <Text style={[t.type.heading, { marginVertical: 6 }]}>vs {live.opponentName}</Text>
            <Button label="Resume match" onPress={() => router.push(`/match/${live.id}/live`)} />
          </Card>
        </Rise>
      ) : null}

      <Rise index={1} style={styles.ctas}>
        <Button
          testID="start-match"
          label="Start a match"
          size="lg"
          hint="Set up scoring and recording for a new match"
          onPress={() => router.push('/match/new')}
          style={{ flex: 1.25 }}
        />
        <Button label="Practice" variant="ball" size="lg" onPress={() => router.push('/practice')} style={{ flex: 1 }} />
      </Rise>

      <Rise index={2}>
        <Card tone="ball" style={{ marginTop: 22, padding: 20, overflow: 'hidden' }}>
          <View style={styles.courtMotif} pointerEvents="none">
            <CourtLines width={120} color="rgba(15,17,21,0.13)" />
          </View>
          <View style={styles.weekHead}>
            <View>
              <Text style={[t.type.label, { color: t.color.onBall, opacity: 0.7 }]}>This week</Text>
              <Text
                accessibilityLabel={streak > 0 ? `${streak} day streak` : 'No streak yet'}
                style={{ fontFamily: t.fonts.serif, fontSize: 44, lineHeight: serifLine(44), letterSpacing: -0.8, color: t.color.onBall, marginTop: 4 }}
              >
                {streak > 0 ? `${streak}-day streak` : 'Start a streak'}
              </Text>
            </View>
            <View style={[styles.record, { backgroundColor: t.color.onBall }]} accessible accessibilityLabel={`Season record ${record.wins} wins, ${record.losses} losses`}>
              <Text style={{ fontFamily: t.fonts.display, fontSize: 18, color: t.color.ball, fontVariant: ['tabular-nums'] }}>
                {record.wins}–{record.losses}
              </Text>
            </View>
          </View>
          <Meter label="Time on court" value={`${progress.minutes} / ${goals.weeklyMinutes} min`} pct={progress.minutesPct} />
          <Meter label="Matches" value={`${progress.matches} / ${goals.weeklyMatches}`} pct={progress.matchesPct} />
          <Meter
            label="1st serve in"
            value={progress.firstServePct === null ? `— / ${serveGoal}%` : `${Math.round(progress.firstServePct * 100)}% / ${serveGoal}%`}
            pct={progress.firstServePct === null ? 0 : Math.min(1, progress.firstServePct / Math.max(0.01, goals.firstServePct))}
          />
        </Card>
      </Rise>

      <Rise index={3}>
        <Section title="Recent matches" action={matches.length > 3 ? <Button label="See all" variant="ghost" onPress={() => router.push('/matches')} /> : undefined}>
          {matches.length === 0 ? (
            <Card>
              <Text style={t.type.bodyStrong}>No matches yet</Text>
              <Text style={[t.type.small, { marginTop: 4 }]}>
                Prop your phone on the fence or bag, start a match and play. Seam listens for the end of each point and keeps score with you.
              </Text>
            </Card>
          ) : (
            matches.slice(0, 3).map((m, i) => (
              <Rise key={m.id} index={4 + i}>
                <MatchRow match={m} />
              </Rise>
            ))
          )}
        </Section>
      </Rise>
    </Screen>
  );
}

const styles = StyleSheet.create({
  ctas: { flexDirection: 'row', gap: 12, marginTop: 22 },
  liveHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  weekHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 },
  meterHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  record: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  courtMotif: { position: 'absolute', right: 64, top: -150, transform: [{ rotate: '90deg' }] },
});
