/** Where your video is, how much room is left, and what is still uploading. */
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/Button';
import { ToggleRow } from '@/components/ui/Controls';
import { Card, Rows, Screen, Section } from '@/components/ui/Screen';
import { Eyebrow, Headline, Em } from '@/components/ui/Type';
import { formatBytes } from '@/domain/cloudBudget';
import { RecordingRow } from '@/features/sync/RecordingRow';
import { listRecordings, RecordingInfo } from '@/features/sync/recordings';
import { describeRoom, describeUpload } from '@/features/sync/words';
import { useAuth } from '@/lib/auth';
import { uploadPass, useUploads } from '@/lib/cloud/uploads';
import { StorageSummary, storageSummary } from '@/lib/cloud/videoCloud';
import { freeSpace } from '@/lib/deviceSpace';
import { isCloudEnabled } from '@/lib/supabase';
import { selectMatches, selectSessions, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

type Cloud = { state: 'loading' } | { state: 'ready'; summary: StorageSummary | null } | { state: 'failed'; message: string };

/** Keeps "700 MB" on one line. */
const unbroken = (bytes: number): string => formatBytes(bytes).replace(' ', '\u00a0');

function Meter({ used, limit }: { used: number; limit: number }) {
  const t = useTheme();
  const share = limit > 0 ? Math.min(1, used / limit) : 1;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Cloud video used"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      style={[styles.meter, { backgroundColor: t.color.surfaceAlt, borderColor: t.color.border }]}
    >
      <View style={{ width: `${share * 100}%`, height: '100%', backgroundColor: share > 0.9 ? t.color.danger : t.color.primary }} />
    </View>
  );
}

function CloudCard({ cloud, retry }: { cloud: Cloud; retry: () => void }) {
  const t = useTheme();
  if (cloud.state === 'loading') return <Text style={t.type.small}>Checking your cloud storage…</Text>;
  if (cloud.state === 'failed') {
    return (
      <>
        <Text accessibilityLiveRegion="polite" style={[t.type.small, { marginBottom: 10 }]}>{cloud.message}</Text>
        <Button label="Try again" variant="secondary" onPress={retry} />
      </>
    );
  }
  const s = cloud.summary;
  if (!s) return <Text style={t.type.small}>Storage limits aren’t available yet. Backups still work.</Text>;
  return (
    <>
      <Eyebrow>{s.label} plan</Eyebrow>
      <Headline size={28} header={false} style={{ marginTop: 4, marginBottom: 12 }}>
        {unbroken(s.used)} <Em>of {unbroken(s.limit)}</Em>
      </Headline>
      <Meter used={s.used} limit={s.limit} />
      <Text style={[t.type.small, { marginTop: 10 }]}>{describeRoom(Math.max(0, s.limit - s.used))}.</Text>
      <Text style={[t.type.small, { marginTop: 4 }]}>Scores, stats and notes always sync and don’t count.</Text>
    </>
  );
}

export default function Storage() {
  const t = useTheme();
  const { session } = useAuth();
  const signedIn = Boolean(session);
  const matches = useAppStore(useShallow(selectMatches));
  const sessions = useAppStore(useShallow(selectSessions));
  const wifiOnly = useAppStore((s) => s.settings.wifiOnlyUploads);
  const setSettings = useAppStore((s) => s.setSettings);
  const upload = useUploads();
  const [cloud, setCloud] = useState<Cloud>({ state: 'loading' });
  const [free, setFree] = useState<number | null>(null);
  const [list, setList] = useState<RecordingInfo[] | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let current = true;
    void listRecordings(matches, sessions).then((l) => current && setList(l));
    void freeSpace().then((n) => current && setFree(n));
    return () => {
      current = false;
    };
  }, [matches, sessions, version]);

  // Asked again whenever an upload finishes, so the meter follows.
  useEffect(() => {
    if (!signedIn) return;
    let current = true;
    storageSummary().then(
      (summary) => current && setCloud({ state: 'ready', summary }),
      (e: unknown) => current && setCloud({ state: 'failed', message: e instanceof Error ? e.message : 'Could not check cloud storage.' }),
    );
    return () => {
      current = false;
    };
  }, [signedIn, version, upload.done, upload.state]);

  const onDevice = useMemo(() => (list ?? []).reduce((n, r) => n + r.localBytes, 0), [list]);
  const uploadText = describeUpload(upload, list?.find((r) => r.id === upload.ownerId)?.title ?? null);
  const canRetry = upload.state === 'error' || upload.state === 'full';

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: 'Video storage' }} />
      <Section title="Cloud">
        <Card>
          {signedIn ? (
            <CloudCard cloud={cloud} retry={refresh} />
          ) : (
            <>
              <Text style={t.type.body}>{isCloudEnabled ? 'Sign in to back up video and watch it on your other devices.' : 'This build runs offline only. Video stays on this device.'}</Text>
              {isCloudEnabled ? <Button label="Sign in" onPress={() => router.push('/auth')} style={{ marginTop: 12 }} /> : null}
            </>
          )}
        </Card>
        {signedIn && uploadText ? (
          <Card tone="alt" style={{ marginTop: 12 }}>
            <Text accessibilityLiveRegion="polite" style={t.type.body}>{uploadText}</Text>
            {canRetry ? <Button label="Try again now" variant="secondary" onPress={() => void uploadPass({ retryNow: true }).catch(() => undefined)} style={{ marginTop: 10 }} /> : null}
          </Card>
        ) : null}
        <ToggleRow label="Upload on Wi-Fi only" hint="An hour of video is over 1 GB" value={wifiOnly} onChange={(v) => setSettings({ wifiOnlyUploads: v })} />
      </Section>

      <Section title="This device">
        <Text style={t.type.body}>
          {formatBytes(onDevice)} of Seam video{free === null ? '.' : `. ${describeRoom(free)}.`}
        </Text>
      </Section>

      <Section title="Recordings">
        {list === null ? (
          <Text style={t.type.small}>Looking at your recordings…</Text>
        ) : list.length === 0 ? (
          <Text style={t.type.small}>No video yet. Record a match or a practice session and it shows up here.</Text>
        ) : (
          <Rows>
            {list.map((r) => (
              <RecordingRow key={r.id} recording={r} signedIn={signedIn} onChange={refresh} />
            ))}
          </Rows>
        )}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  meter: { height: 12, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
});
