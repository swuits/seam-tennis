import { useShallow } from "zustand/react/shallow";
import { Redirect, router } from "expo-router";
import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { LaunchMark } from "@/components/brand/Launch";
import { MatchRow } from "@/components/match/MatchRow";
import { Sparkline } from "@/components/tennis/Sparkline";
import { Button } from "@/components/ui/Button";
import { PulseDot, Rise } from "@/components/ui/Motion";
import { PressableScale } from "@/components/ui/PressableScale";
import { Ring } from "@/components/ui/Ring";
import { Card, Screen, Section } from "@/components/ui/Screen";
import { Em, Eyebrow, Numeral, Odometer } from "@/components/ui/Type";
import { chairNote, greeting } from "@/domain/lore";
import { needsWelcome } from "@/domain/onboarding";
import { playStreak, weeklyProgress, winLossRecord } from "@/domain/practice";
import { computeRating } from "@/domain/rating";
import { replay, scoreLine } from "@/domain/scoring";
import {
  selectMatches,
  selectSessions,
  useAppStore,
} from "@/store/useAppStore";
import { useTheme } from "@/theme";

function GoalRing({
  label,
  value,
  pct,
}: {
  label: string;
  value: string;
  pct: number;
}) {
  const t = useTheme();
  return (
    <View style={styles.goal}>
      <Ring
        pct={pct}
        size={58}
        stroke={5}
        color={t.color.text}
        label={`${label}: ${value}`}
      >
        <Text
          style={{
            ...t.fonts.bodyBold,
            fontSize: 12,
            color: t.color.text,
            fontVariant: ["tabular-nums"],
          }}
        >
          {Math.round(pct * 100)}%
        </Text>
      </Ring>
      <Text
        style={[
          t.type.small,
          {
            fontSize: 12,
            marginTop: 6,
            color: t.color.text,
            ...t.fonts.bodyMedium,
          },
        ]}
      >
        {label}
      </Text>
      <Text style={[t.type.small, { fontSize: 11 }]}>{value}</Text>
    </View>
  );
}

/** Someone new gets the welcome first. Links into other screens still open directly. */
export default function HomeTab() {
  const fresh = useAppStore(needsWelcome);
  return fresh ? <Redirect href="/welcome" /> : <Home />;
}

function Home() {
  const t = useTheme();
  const matches = useAppStore(useShallow(selectMatches));
  const sessions = useAppStore(useShallow(selectSessions));
  const goals = useAppStore((s) => s.goals);
  const myName = useAppStore((s) => s.settings.myName);

  const progress = useMemo(
    () => weeklyProgress(goals, matches, sessions),
    [goals, matches, sessions],
  );
  const streak = useMemo(
    () => playStreak(matches, sessions),
    [matches, sessions],
  );
  const record = useMemo(() => winLossRecord(matches), [matches]);
  const rating = useMemo(() => computeRating(matches), [matches]);
  const live = matches.find((m) => m.status === "live" && m.points.length > 0);
  const serveGoal = Math.round(goals.firstServePct * 100);
  const lastDelta = rating.history.at(-1)?.delta ?? 0;
  const servePct =
    progress.firstServePct === null
      ? 0
      : Math.min(
          1,
          progress.firstServePct / Math.max(0.01, goals.firstServePct),
        );

  return (
    <Screen
      animateIn={false}
      eyebrow={`${greeting()}${myName ? `, ${myName}` : ""}`}
      compactTitle="Seam"
      title={
        <>
          Every point, <Em>kept.</Em>
        </>
      }
      right={<LaunchMark size={48} />}
    >
      {live ? (
        <Rise index={0}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Match in progress against ${live.opponentName}. Resume.`}
            onPress={() => router.push(`/match/${live.id}/live`)}
          >
            <Card
              style={{
                marginTop: 18,
                flexDirection: "row",
                alignItems: "center",
                gap: 14,
              }}
            >
              <PulseDot color={t.color.recording} active />
              <View style={{ flex: 1 }}>
                <Eyebrow color={t.color.recording}>On court now</Eyebrow>
                <Text style={[t.type.cardTitle, { marginTop: 2 }]}>
                  vs {live.opponentName}
                </Text>
              </View>
              <Text
                style={{
                  ...t.fonts.displayMedium,
                  fontSize: 16,
                  color: t.color.text,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {scoreLine(
                  replay(live.format, live.firstServer, live.points).state,
                  live.format,
                )}
              </Text>
            </Card>
          </PressableScale>
        </Rise>
      ) : null}

      <Rise index={1} style={styles.ctas}>
        <Button
          testID="start-match"
          label="Start a match"
          size="lg"
          hint="Set up scoring and recording for a new match"
          onPress={() => router.push("/match/new")}
          style={{ flex: 1.3 }}
        />
        <Button
          label="Practice"
          variant="secondary"
          size="lg"
          onPress={() => router.push("/practice")}
          style={{ flex: 1 }}
        />
      </Rise>

      <Rise index={2}>
        <Card style={{ marginTop: 24, padding: 20 }}>
          <View style={styles.weekHead}>
            <View>
              <Eyebrow>This week</Eyebrow>
              <Text
                accessibilityLabel={
                  streak > 0 ? `${streak} day streak` : "No streak yet"
                }
                style={[
                  t.type.cardTitle,
                  { fontSize: 32, lineHeight: 38, marginTop: 4 },
                ]}
              >
                {streak > 0 ? (
                  <>
                    {streak}-day <Em>streak</Em>
                  </>
                ) : (
                  <>
                    Start a <Em>streak</Em>
                  </>
                )}
              </Text>
            </View>
            <Odometer
              value={progress.minutes}
              unit=" min"
              size={30}
              accessibilityLabel={`${progress.minutes} minutes on court`}
            />
          </View>
          <View style={styles.goals}>
            <GoalRing
              label="On court"
              value={`${progress.minutes}/${goals.weeklyMinutes} min`}
              pct={progress.minutesPct}
            />
            <GoalRing
              label="Matches"
              value={`${progress.matches}/${goals.weeklyMatches}`}
              pct={progress.matchesPct}
            />
            <GoalRing
              label="1st serve"
              value={
                progress.firstServePct === null
                  ? `—/${serveGoal}%`
                  : `${Math.round(progress.firstServePct * 100)}/${serveGoal}%`
              }
              pct={servePct}
            />
          </View>
        </Card>
      </Rise>

      <Rise index={3} style={styles.bento}>
        <PressableScale
          style={{ flex: 1.25 }}
          accessibilityRole="button"
          accessibilityLabel={`Seam rating ${rating.rating}. Open your profile.`}
          onPress={() => router.push("/profile")}
        >
          <Card style={styles.tile}>
            <Eyebrow>Seam rating</Eyebrow>
            <Odometer
              value={rating.rating}
              size={38}
              style={{ marginTop: 6 }}
            />
            <View style={styles.tileFoot}>
              <Text
                style={[
                  t.type.small,
                  {
                    fontSize: 12,
                    color:
                      lastDelta > 0
                        ? t.color.success
                        : lastDelta < 0
                          ? t.color.danger
                          : t.color.textMuted,
                    ...t.fonts.bodyBold,
                  },
                ]}
              >
                {!rating.history.length
                  ? "Play a match"
                  : lastDelta === 0
                    ? "Steady"
                    : `${lastDelta > 0 ? "▲" : "▼"} ${Math.abs(lastDelta)} last match`}
              </Text>
              <Sparkline
                values={[1500, ...rating.history.map((h) => h.rating)]}
                width={70}
                height={26}
              />
            </View>
          </Card>
        </PressableScale>
        <Card style={[styles.tile, { flex: 1 }]}>
          <Eyebrow>Record</Eyebrow>
          <Numeral
            value={`${record.wins}–${record.losses}`}
            size={38}
            style={{ marginTop: 6 }}
            accessibilityLabel={`${record.wins} wins, ${record.losses} losses`}
          />
          <Text style={[t.type.small, { fontSize: 12, marginTop: "auto" }]}>
            {record.wins + record.losses
              ? `${Math.round((record.wins / (record.wins + record.losses)) * 100)}% won`
              : "No results yet"}
          </Text>
        </Card>
      </Rise>

      <Rise index={4}>
        <Section
          eyebrow="Order of play"
          title="Recent matches"
          action={
            matches.length > 3 ? (
              <Button
                label="See all"
                variant="ghost"
                size="sm"
                onPress={() => router.push("/matches")}
              />
            ) : undefined
          }
        >
          {matches.length === 0 ? (
            <Card>
              <Text style={t.type.cardTitle}>
                Quiet, <Em>please.</Em>
              </Text>
              <Text style={[t.type.small, { marginTop: 6 }]}>
                Prop your phone on the fence or your bag, start a match and
                play. Seam listens for the end of each point and keeps score
                with you.
              </Text>
            </Card>
          ) : (
            matches.slice(0, 3).map((m, i) => (
              <Rise key={m.id} index={5 + i}>
                <MatchRow match={m} />
              </Rise>
            ))
          )}
        </Section>
      </Rise>

      <Rise index={8}>
        <View
          style={[styles.note, { borderColor: t.color.hairline }]}
          accessible
          accessibilityLabel={`From the chair: ${chairNote()}`}
        >
          <Eyebrow>From the chair</Eyebrow>
          <Text
            style={[
              t.type.body,
              { ...t.fonts.quote, fontSize: 19, lineHeight: 26, marginTop: 6 },
            ]}
          >
            {chairNote()}
          </Text>
        </View>
      </Rise>
    </Screen>
  );
}

const styles = StyleSheet.create({
  ctas: { flexDirection: "row", gap: 12, marginTop: 24 },
  weekHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 20,
  },
  goals: { flexDirection: "row", justifyContent: "space-between" },
  goal: { alignItems: "center", flex: 1 },
  bento: { flexDirection: "row", gap: 12, marginTop: 12 },
  tile: { minHeight: 146 },
  tileFoot: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginTop: "auto",
    paddingTop: 8,
  },
  note: {
    marginTop: 36,
    paddingTop: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
