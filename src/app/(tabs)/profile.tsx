import { useShallow } from "zustand/react/shallow";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Stamp } from "@/components/tennis/Stamp";
import { Em, Eyebrow, Numeral } from "@/components/ui/Type";
import { careerStamps, StampId, STAMPS } from "@/domain/lore";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Controls";
import { Card, Screen, Section } from "@/components/ui/Screen";
import { WorkerStatus } from "@/components/vision/WorkerStatus";
import { winLossRecord } from "@/domain/practice";
import { useAuth } from "@/lib/auth";
import { isCloudEnabled } from "@/lib/supabase";
import { syncNow } from "@/lib/sync";
import {
  selectMatches,
  selectSessions,
  useAppStore,
} from "@/store/useAppStore";
import { InkTheme, useTheme } from "@/theme";

const clampInt = (
  v: string,
  min: number,
  max: number,
  fallback: number,
): number => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export default function Profile() {
  const t = useTheme();
  const { session, signOut } = useAuth();
  const goals = useAppStore((s) => s.goals);
  const setGoals = useAppStore((s) => s.setGoals);
  const lastSyncAt = useAppStore((s) => s.lastSyncAt);
  const matches = useAppStore(useShallow(selectMatches));
  const sessions = useAppStore(useShallow(selectSessions));
  const record = winLossRecord(matches);
  const myName = useAppStore((s) => s.settings.myName);
  const keepUps = useAppStore((s) => s.settings.keepUpsBest ?? 0);
  const stamps = useMemo(() => careerStamps(matches), [matches]);
  const earned = new Map(stamps.map((x) => [x.id, x.count]));
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [minutes, setMinutes] = useState(String(goals.weeklyMinutes));
  const [weeklyMatches, setWeeklyMatches] = useState(
    String(goals.weeklyMatches),
  );
  const [serve, setServe] = useState(
    String(Math.round(goals.firstServePct * 100)),
  );

  const sync = async (): Promise<void> => {
    setSyncing(true);
    try {
      const r = await syncNow();
      setSyncMsg(`Synced. Sent ${r.pushed}, received ${r.pulled}.`);
    } catch (e) {
      setSyncMsg(
        e instanceof Error ? e.message : "Sync failed. Check your connection.",
      );
    } finally {
      setSyncing(false);
    }
  };

  const saveGoals = (): void =>
    setGoals({
      weeklyMinutes: clampInt(minutes, 0, 3000, goals.weeklyMinutes),
      weeklyMatches: clampInt(weeklyMatches, 0, 30, goals.weeklyMatches),
      firstServePct:
        clampInt(serve, 0, 100, Math.round(goals.firstServePct * 100)) / 100,
    });

  return (
    <Screen
      compactTitle={myName || "You"}
      title={
        myName ? (
          <>
            {myName.split(" ")[0]}, <Em>on court.</Em>
          </>
        ) : (
          "You"
        )
      }
    >
      <InkTheme ink="sun">
        <RecordCard
          record={record}
          matches={matches.length}
          sessions={sessions.length}
          keepUps={keepUps}
        />
      </InkTheme>

      <Section title="Your game">
        <Card>
          <Text style={t.type.body}>
            What stands out across your matches, what to practise, and whether
            your numbers are really moving.
          </Text>
          <Button
            label="See takeaways & trends"
            variant="secondary"
            onPress={() => router.push("/trends")}
            style={{ marginTop: 14 }}
          />
        </Card>
      </Section>

      <Section
        title={`${stamps.length} of ${Object.keys(STAMPS).length} stamps`}
      >
        <View style={styles.stamps}>
          {(Object.keys(STAMPS) as StampId[]).map((id) => (
            <Stamp
              key={id}
              id={id}
              earned={earned.has(id)}
              count={earned.get(id)}
            />
          ))}
        </View>
      </Section>

      <Section title="Account">
        <Card>
          {!isCloudEnabled ? (
            <Text style={t.type.body}>
              This build runs offline only. Everything is saved on this device.
            </Text>
          ) : session ? (
            <>
              <Text style={t.type.bodyStrong}>{session.user.email}</Text>
              <Text style={[t.type.small, { marginBottom: 12 }]}>
                Matches, practice and notes sync across your devices.
                {lastSyncAt
                  ? ` Last sync ${new Date(lastSyncAt).toLocaleTimeString()}.`
                  : ""}
              </Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Button
                  label="Sync now"
                  variant="secondary"
                  loading={syncing}
                  onPress={sync}
                  style={{ flex: 1 }}
                />
                <Button
                  label="Sign out"
                  variant="ghost"
                  onPress={() => signOut().catch(() => undefined)}
                  style={{ flex: 1 }}
                />
              </View>
              {syncMsg ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[t.type.small, { marginTop: 8 }]}
                >
                  {syncMsg}
                </Text>
              ) : null}
            </>
          ) : (
            <>
              <Text style={t.type.bodyStrong}>
                Seam works without an account.
              </Text>
              <Text style={[t.type.small, { marginVertical: 8 }]}>
                Create a free account to back up video, sync between phone and
                computer, and share matches with your coach.
              </Text>
              <Button
                label="Sign in or create account"
                onPress={() => router.push("/auth")}
              />
            </>
          )}
        </Card>
      </Section>

      {session ? (
        <Section title="Seam Vision worker">
          <Card>
            <Text style={[t.type.small, { marginBottom: 10 }]}>
              Ball tracking and line calls run on your Mac. This shows whether
              it’s ready.
            </Text>
            <WorkerStatus />
          </Card>
        </Section>
      ) : null}

      <Section title="Weekly goals">
        <Card>
          <Field
            label="Minutes on court per week"
            value={minutes}
            onChangeText={setMinutes}
            keyboardType="number-pad"
            onBlur={saveGoals}
          />
          <Field
            label="Matches per week"
            value={weeklyMatches}
            onChangeText={setWeeklyMatches}
            keyboardType="number-pad"
            onBlur={saveGoals}
          />
          <Field
            label="First serve in target (%)"
            value={serve}
            onChangeText={setServe}
            keyboardType="number-pad"
            onBlur={saveGoals}
          />
          <Button label="Save goals" variant="secondary" onPress={saveGoals} />
        </Card>
      </Section>

      <Section title="App">
        <View style={{ gap: 10, marginBottom: 10 }}>
          <Button
            label="Player profile & rackets"
            variant="secondary"
            onPress={() => router.push("/player")}
          />
          <Button
            label="Video storage"
            variant="secondary"
            onPress={() => router.push("/storage")}
          />
          <Button
            label="Data & privacy"
            variant="secondary"
            onPress={() => router.push("/privacy")}
          />
        </View>
        <Button
          label="Settings & accessibility"
          variant="secondary"
          onPress={() => router.push("/settings")}
        />
      </Section>
    </Screen>
  );
}

function RecordCard({
  record,
  matches,
  sessions,
  keepUps,
}: {
  record: ReturnType<typeof winLossRecord>;
  matches: number;
  sessions: number;
  keepUps: number;
}) {
  const t = useTheme();
  return (
    <Card style={{ marginTop: 16, padding: 20 }}>
      <View
        accessible
        accessibilityLabel={`${record.wins} wins, ${record.losses} losses`}
      >
        <Numeral value={`${record.wins}–${record.losses}`} size={72} />
        <Text style={t.type.bodyStrong}>Won–lost</Text>
      </View>
      <View style={[styles.kpis, { borderTopColor: t.color.hairline }]}>
        {[
          { label: "Matches", value: String(matches) },
          { label: "Practices", value: String(sessions) },
          { label: "Keep-ups", value: String(keepUps) },
        ].map((k) => (
          <View
            key={k.label}
            style={{ flex: 1 }}
            accessible
            accessibilityLabel={`${k.label}: ${k.value}`}
          >
            <Eyebrow>{k.label}</Eyebrow>
            <Numeral value={k.value} size={26} style={{ marginTop: 2 }} />
          </View>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  kpis: {
    flexDirection: "row",
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  stamps: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 16,
    justifyContent: "flex-start",
    paddingVertical: 6,
  },
});
