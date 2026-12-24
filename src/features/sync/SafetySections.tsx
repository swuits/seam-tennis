/** The parts of Data & privacy about not losing anything: sync status, other versions, deleted items. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/Button';
import { Card, Rows, Section } from '@/components/ui/Screen';
import { Match, PracticeSession } from '@/domain/types';
import { useAuth } from '@/lib/auth';
import { revokeShareLink } from '@/lib/cloud/videoCloud';
import { isCloudEnabled } from '@/lib/supabase';
import { DeletedRecord, listDeleted, restoreDeleted, syncNow, unsyncedCount, useSyncStatus } from '@/lib/sync';
import { selectMatches, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { useAction } from './useAction';

const titleOf = (kind: 'match' | 'session', r: Match | PracticeSession): string => (kind === 'match' ? `vs ${(r as Match).opponentName}` : (r as PracticeSession).title);
const when = (iso: string): string => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const items = (n: number): string => `${n} ${n === 1 ? 'change' : 'changes'}`;

function Row({ title, detail, children }: { title: string; detail: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, paddingVertical: 12 }}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160 }}>
        <Text style={t.type.bodyStrong}>{title}</Text>
        <Text style={t.type.small}>{detail}</Text>
      </View>
      {children}
    </View>
  );
}

function Message({ text }: { text: string | null }) {
  const t = useTheme();
  return text ? (
    <Text accessibilityLiveRegion="polite" style={[t.type.small, { marginTop: 8 }]}>
      {text}
    </Text>
  ) : null;
}

/** Problems with saving on this device: the one thing that must never be quiet. */
export function StorageWarning() {
  const t = useTheme();
  const health = useAppStore((s) => s.storageHealth);
  const text = health.readError
    ? 'Your saved data could not be opened. Nothing is being overwritten. Close Seam and open it again.'
    : health.writeError
      ? 'Your latest changes could not be saved on this device. Free up some space; Seam keeps trying.'
      : health.damaged
        ? `${health.damaged} saved ${health.damaged === 1 ? 'item was' : 'items were'} damaged and set aside. If you use an account, sync brings back the copy in the cloud.`
        : null;
  return text ? (
    <Card tone="alt" style={{ marginTop: 16 }}>
      <Text accessibilityRole="alert" style={[t.type.body, { color: t.color.danger }]}>{text}</Text>
    </Card>
  ) : null;
}

export function SyncSection() {
  const t = useTheme();
  const { session } = useAuth();
  const waiting = useAppStore(unsyncedCount);
  const lastSyncAt = useAppStore((s) => s.lastSyncAt);
  const refused = useAppStore((s) => Object.values(s.sync.records).filter((r) => r.rejected).length);
  const status = useSyncStatus();
  const { busy, message, run } = useAction();
  if (!session) {
    return (
      <Section title="Sync">
        <Card>
          <Text style={t.type.body}>Everything is saved on this device only. If you lose the device, it’s gone.</Text>
          {isCloudEnabled ? <Button label="Sign in to keep a copy" onPress={() => router.push('/auth')} style={{ marginTop: 12 }} /> : null}
        </Card>
      </Section>
    );
  }
  return (
    <Section title="Sync">
      <Card>
        <Text style={t.type.bodyStrong}>{waiting === 0 ? 'Everything is in the cloud' : `${items(waiting)} waiting to sync`}</Text>
        <Text style={[t.type.small, { marginBottom: 12 }]}>{lastSyncAt ? `Last sync ${when(lastSyncAt)}.` : 'Not synced yet.'} Video is separate: see Video storage.</Text>
        {status.error ? <Text style={[t.type.small, { color: t.color.danger, marginBottom: 12 }]}>{status.error}</Text> : null}
        {refused ? <Text style={[t.type.small, { color: t.color.danger, marginBottom: 12 }]}>The server refused {items(refused)}. They stay saved on this device.</Text> : null}
        <Button
          label="Sync now"
          variant="secondary"
          loading={busy === 'sync' || status.syncing}
          onPress={() => run('sync', async () => {
            const r = await syncNow();
            return `Synced. Sent ${r.pushed}, received ${r.pulled}.`;
          })}
        />
        <Message text={message && message !== status.error ? message : null} />
      </Card>
    </Section>
  );
}

export function ConflictsSection() {
  const t = useTheme();
  const conflicts = useAppStore((s) => s.conflicts);
  const restore = useAppStore((s) => s.restoreConflict);
  const dismiss = useAppStore((s) => s.dismissConflict);
  if (conflicts.length === 0) return null;
  return (
    <Section title="Changed on two devices">
      <Text style={t.type.small}>Seam kept the newest version. Here is the other one, in case you want it back.</Text>
      <Rows>
        {conflicts.map((c, i) => (
          <Row
            key={`${c.record.id}-${c.at}`}
            title={titleOf(c.kind, c.record)}
            detail={`${c.kind === 'match' ? `${(c.record as Match).points.length} points · ` : ''}edited ${when(c.record.updatedAt)}`}
          >
            <Button label="Use this one" hint={`Swap in this version of ${titleOf(c.kind, c.record)}. The current one stays here.`} size="sm" variant="secondary" onPress={() => restore(i)} />
            <Button label="Discard" hint={`Discard this version of ${titleOf(c.kind, c.record)}`} size="sm" variant="ghost" onPress={() => dismiss(i)} />
          </Row>
        ))}
      </Rows>
    </Section>
  );
}

export function DeletedSection() {
  const t = useTheme();
  const { session } = useAuth();
  const [list, setList] = useState<DeletedRecord[] | null>(null);
  const { busy, message, run } = useAction();
  if (!session) return null;
  const load = () =>
    run('load', async () => {
      setList(await listDeleted());
      return null;
    });
  const restore = (d: DeletedRecord) =>
    run(d.record.id, async () => {
      await restoreDeleted(d);
      setList((l) => l?.filter((x) => x.record.id !== d.record.id) ?? null);
      return `${titleOf(d.kind, d.record)} is back.`;
    });
  return (
    <Section title="Recently deleted">
      <Text style={[t.type.small, { marginBottom: 10 }]}>Matches and practice stay here for 30 days. Their video is deleted right away.</Text>
      {list === null ? <Button label="Show deleted items" variant="secondary" loading={busy === 'load'} onPress={load} /> : null}
      {list?.length === 0 ? <Text style={t.type.body}>Nothing here.</Text> : null}
      <Rows>
        {(list ?? []).map((d) => (
          <Row key={d.record.id} title={titleOf(d.kind, d.record)} detail={`Deleted ${when(d.deletedAt)}`}>
            <Button label="Restore" hint={`Restore ${titleOf(d.kind, d.record)}`} size="sm" variant="secondary" loading={busy === d.record.id} onPress={() => restore(d)} />
          </Row>
        ))}
      </Rows>
      <Message text={message} />
    </Section>
  );
}

export function SharedLinksSection() {
  const t = useTheme();
  const shared = useAppStore(useShallow((s) => selectMatches(s).filter((m) => m.shareToken)));
  const { busy, message, run } = useAction();
  return (
    <Section title="Shared links">
      {shared.length === 0 ? <Text style={t.type.small}>No match is shared. A share link lets anyone who has it watch that match and comment.</Text> : null}
      <Rows>
        {shared.map((m) => (
          <Row key={m.id} title={`vs ${m.opponentName}`} detail="Anyone with the link can watch and comment">
            <Button
              label="Switch off"
              hint={`Switch off the share link for the match vs ${m.opponentName}`}
              size="sm"
              variant="secondary"
              loading={busy === m.id}
              onPress={() => run(m.id, async () => {
                await revokeShareLink(m.id);
                return `The link for vs ${m.opponentName} no longer works.`;
              })}
            />
          </Row>
        ))}
      </Rows>
      <Message text={message} />
    </Section>
  );
}
