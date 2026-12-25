import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { HoldButton } from '@/components/ui/HoldButton';
import { formatBytes } from '@/domain/cloudBudget';
import { uploadPass } from '@/lib/cloud/uploads';
import { freeUpDevice, removeFromCloud } from '@/lib/cloud/videoCloud';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { placeOf, RecordingInfo } from './recordings';
import { useAction } from './useAction';
import { describeRecording } from './words';

/** Ask for a backup; the upload itself runs in the background. */
function askForBackup(r: RecordingInfo): void {
  const now = new Date().toISOString();
  const s = useAppStore.getState();
  if (r.kind === 'match') s.mutateMatch(r.id, (m) => ({ ...m, cloudCopy: 'keep', updatedAt: now }));
  else s.mutateSession(r.id, (x) => ({ ...x, cloudCopy: 'keep', updatedAt: now }));
  void uploadPass({ retryNow: true }).catch(() => undefined);
}

export function RecordingRow({ recording: r, signedIn, onChange }: { recording: RecordingInfo; signedIn: boolean; onChange: () => void }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const { busy, message, run } = useAction();
  const place = placeOf(r);
  const inCloud = r.partsInCloud > 0;
  const act = (key: string, work: () => Promise<string | null>) => run(key, work).finally(onChange);

  const free = () => act('free', async () => `Freed ${formatBytes(await freeUpDevice(r.kind, r.id))} on this device.`);
  const remove = (evenIfLastCopy: boolean) =>
    act('remove', async () => {
      await removeFromCloud(r.kind, r.id, 'none', { evenIfLastCopy });
      return evenIfLastCopy ? 'Video deleted from the cloud.' : 'Backup removed. The video is still on this device.';
    });

  return (
    <View style={{ paddingVertical: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={t.type.bodyStrong} numberOfLines={1}>
            {r.title}
          </Text>
          <Text style={t.type.small}>
            {new Date(r.at).toLocaleDateString()} · {describeRecording(r)}
          </Text>
        </View>
        {signedIn && place === 'phone' ? <Button label="Back up" hint={`Back up the video of ${r.title}`} size="sm" variant="secondary" onPress={() => { askForBackup(r); onChange(); }} /> : null}
        {signedIn && (inCloud || place === 'uploading') ? (
          <Button label={open ? 'Close' : 'Manage'} hint={`Options for ${r.title}`} size="sm" variant="ghost" onPress={() => setOpen(!open)} />
        ) : null}
      </View>
      {open ? (
        <View style={{ gap: 10, marginTop: 10 }}>
          {place === 'both' ? <Button label="Remove from this device" hint="Checks the backup first. You can still watch it from the cloud." variant="secondary" loading={busy === 'free'} onPress={free} /> : null}
          {r.complete ? (
            <Button label={inCloud ? 'Remove the backup' : 'Don’t back up'} variant="ghost" loading={busy === 'remove'} onPress={() => remove(false)} />
          ) : (
            <>
              <Text style={t.type.small}>This device doesn’t have the whole video, so the cloud may hold the only copy.</Text>
              <HoldButton label="Hold to delete the cloud video" tone="danger" onConfirm={() => remove(true)} />
            </>
          )}
        </View>
      ) : null}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={[t.type.small, { marginTop: 8 }]}>
          {message}
        </Text>
      ) : null}
    </View>
  );
}
