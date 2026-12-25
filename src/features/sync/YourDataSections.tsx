/** The parts of Data & privacy about control: permissions, export, erase, delete account. */
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { HoldButton } from '@/components/ui/HoldButton';
import { Card, Rows, Section } from '@/components/ui/Screen';
import { deleteAccount, eraseDevice, exportJson } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import { PermissionInfo, PermissionState, readPermissions } from '@/lib/permissions';
import { saveText } from '@/lib/saveText';
import { unsyncedCount } from '@/lib/sync';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { useAction } from './useAction';

const STATE_LABEL: Record<PermissionState, string> = { allowed: 'Allowed', blocked: 'Blocked', 'not asked': 'Not asked yet', unknown: 'Can’t tell' };

export function PermissionsSection() {
  const t = useTheme();
  const [list, setList] = useState<PermissionInfo[]>([]);
  useEffect(() => {
    let current = true;
    const load = () => void readPermissions().then((l) => current && setList(l));
    load();
    // Read again after a trip to the system settings.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => {
      current = false;
      sub.remove();
    };
  }, []);
  return (
    <Section title="Permissions">
      <Rows>
        {list.map((p) => (
          <View key={p.key} accessible accessibilityLabel={`${p.label}: ${STATE_LABEL[p.state]}. ${p.why}`} style={{ flexDirection: 'row', gap: 12, paddingVertical: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={t.type.bodyStrong}>{p.label}</Text>
              <Text style={t.type.small}>{p.why}</Text>
            </View>
            <Text style={[t.type.small, { color: p.state === 'blocked' ? t.color.danger : t.color.textMuted }]}>{STATE_LABEL[p.state]}</Text>
          </View>
        ))}
      </Rows>
      {Platform.OS === 'web' ? (
        <Text style={t.type.small}>Change these in your browser’s site settings.</Text>
      ) : (
        <Button label="Open system settings" variant="secondary" onPress={() => void Linking.openSettings().catch(() => undefined)} />
      )}
    </Section>
  );
}

export function WhereDataGoesSection() {
  const t = useTheme();
  const lines = [
    'Without an account, matches, notes and video stay on this device.',
    'With an account, scores, stats and notes sync to the cloud. Other players can’t see them unless you share a match.',
    'Video is uploaded when you back it up, share it or have it analysed. Analysis copies are deleted as they are read.',
    'Court conditions send a rounded location to Open-Meteo, a weather service.',
    'Voice commands use your device’s speech recogniser, which may use Apple’s or Google’s servers.',
  ];
  return (
    <Section title="Where your data goes">
      <Rows>
        {lines.map((l) => (
          <Text key={l} style={[t.type.body, { paddingVertical: 10 }]}>
            {l}
          </Text>
        ))}
      </Rows>
    </Section>
  );
}

export function YourDataSection() {
  const t = useTheme();
  const { session } = useAuth();
  const waiting = useAppStore(unsyncedCount);
  const { busy, message, run } = useAction();
  const [open, setOpen] = useState<'erase' | 'account' | null>(null);
  const exportAll = () =>
    run('export', async () => {
      await saveText(`seam-export-${new Date().toISOString().slice(0, 10)}.json`, exportJson());
      return 'Export ready. Video files are not included.';
    });
  const erase = () =>
    run('erase', async () => {
      await eraseDevice();
      setOpen(null);
      return 'This device is empty.';
    });
  const remove = () =>
    run('account', async () => {
      await deleteAccount();
      setOpen(null);
      return 'Your account and everything in the cloud are deleted.';
    });
  const eraseWarning = session
    ? waiting > 0
      ? `This signs you out and removes every match and video from this device. ${waiting} ${waiting === 1 ? 'change has' : 'changes have'} not synced and will be lost.`
      : 'This signs you out and removes every match and video from this device. What has synced stays in your account; video that isn’t backed up is lost.'
    : 'This removes every match and video from this device. There is no other copy.';

  return (
    <Section title="Your data">
      <View style={{ gap: 10 }}>
        <Button label="Export everything" hint="Saves matches, practice, notes and your profile as a JSON file" variant="secondary" loading={busy === 'export'} onPress={exportAll} />
        <Button label="Erase this device" variant="ghost" onPress={() => setOpen(open === 'erase' ? null : 'erase')} />
        {open === 'erase' ? (
          <Card>
            <Text style={[t.type.body, { marginBottom: 12 }]}>{eraseWarning}</Text>
            <HoldButton label="Hold to erase this device" tone="danger" onConfirm={erase} />
          </Card>
        ) : null}
        {session ? <Button label="Delete account" variant="ghost" onPress={() => setOpen(open === 'account' ? null : 'account')} /> : null}
        {open === 'account' ? (
          <Card>
            <Text style={[t.type.body, { marginBottom: 12 }]}>
              This deletes your account, every backup, every synced match and every share link. It can’t be undone. What is on this device stays here.
            </Text>
            <HoldButton label="Hold to delete my account" tone="danger" onConfirm={remove} />
          </Card>
        ) : null}
        {busy === 'erase' || busy === 'account' ? <Text style={t.type.small}>Deleting…</Text> : null}
        {message ? (
          <Text accessibilityLiveRegion="polite" style={t.type.small}>
            {message}
          </Text>
        ) : null}
      </View>
    </Section>
  );
}
