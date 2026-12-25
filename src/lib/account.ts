/** Your data, in your hands: export everything, erase this device, delete the account. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DAMAGED_PREFIX } from '@/store/recordStorage';
import { NEW_SYNC, useAppStore } from '@/store/useAppStore';
import { deleteOwner } from '@/lib/video/videoStore';
import { userId } from './cloud/videoCloud';
import { requireSupabase, supabase } from './supabase';

/** Everything Seam stores about you except the video files, as readable JSON. */
export function exportJson(): string {
  const s = useAppStore.getState();
  return JSON.stringify(
    {
      app: 'Seam',
      format: 1,
      exportedAt: new Date().toISOString(),
      profile: { name: s.settings.myName, ...s.player },
      goals: s.goals,
      matches: Object.values(s.matches),
      practiceSessions: Object.values(s.sessions),
      opponents: Object.values(s.opponents),
    },
    null,
    2,
  );
}

const PAGE = 1000;

/** Remove every file in the account's folder ({uid}/{recording}/{file}). */
async function removeAllVideo(uid: string): Promise<void> {
  const bucket = requireSupabase().storage.from('videos');
  const list = async (path: string): Promise<string[]> => {
    const { data, error } = await bucket.list(path, { limit: PAGE });
    if (error) throw new Error(`Could not list your video: ${error.message}`);
    return (data ?? []).map((f) => `${path}/${f.name}`);
  };
  for (;;) {
    const folders = await list(uid);
    if (folders.length === 0) return;
    for (const folder of folders) {
      const files = await list(folder);
      const { data, error } = await bucket.remove(files.length ? files : [folder]);
      if (error) throw new Error(`Could not delete your video: ${error.message}`);
      if (!data?.length) throw new Error('Could not delete all of your video. Please try again.');
    }
  }
}

/** Delete the account and everything in the cloud. What is on this device stays, linked to no account. */
export async function deleteAccount(): Promise<void> {
  const uid = await userId();
  const sb = requireSupabase();
  await removeAllVideo(uid);
  const { error } = await sb.rpc('delete_my_account');
  if (error) throw new Error(`Could not delete the account: ${error.message}`);
  const now = new Date().toISOString();
  const forget = <T extends { video: { remotePath?: string }[] }>(r: T): T => ({ ...r, shareToken: undefined, cloudCopy: undefined, video: r.video.map((v) => ({ ...v, remotePath: undefined, cloudAt: now })) });
  const each = <T extends { video: { remotePath?: string }[] }>(bag: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(bag).map(([id, r]) => [id, forget(r)]));
  useAppStore.setState((s) => ({ sync: NEW_SYNC, lastSyncAt: null, tombstones: [], matches: each(s.matches), sessions: each(s.sessions) }));
  await sb.auth.signOut({ scope: 'local' });
}

/** Remove every match, session and video from this device, for every account that used it. Signs out first, or sync would bring it all back. */
export async function eraseDevice(): Promise<void> {
  await supabase?.auth.signOut({ scope: 'local' }); // works offline too
  const keys = await AsyncStorage.getAllKeys();
  // Set-aside accounts: `seam2@<account>:<kind>:<id>`
  const others = keys.filter((k) => k.startsWith('seam2@') || k.startsWith(DAMAGED_PREFIX));
  const s = useAppStore.getState();
  const owners = new Set([
    ...Object.keys(s.matches),
    ...Object.keys(s.sessions),
    ...s.mediaTrash.map((t) => t.ownerId),
    ...others.flatMap((k) => /^seam2@[^:]+:(?:matches|sessions):(.+)$/.exec(k)?.[1] ?? []),
  ]);
  for (const id of owners) await deleteOwner(id);
  await AsyncStorage.multiRemove(others);
  s.resetAll();
  s.setSettings({ myName: '' });
  useAppStore.setState({ profileUpdatedAt: '' });
}
