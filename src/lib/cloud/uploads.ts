/**
 * Background video backup. There is no separate queue to lose: what needs uploading is worked out
 * from the recordings themselves (backup wanted, part not in the cloud), so it survives a crash, a
 * restart or a reinstall, and continues with the next part.
 */
import { create } from 'zustand';
import { backoffMs } from '@/domain/cloudBudget';
import { Match, PracticeSession } from '@/domain/types';
import { uploadGate } from '@/lib/network';
import { deleteOwner, segmentByteSize } from '@/lib/video/videoStore';
import { useAppStore } from '@/store/useAppStore';
import { backupVideo, CloudFullError, purgeCloud, RecordingKind } from './videoCloud';

export interface UploadStatus {
  state: 'idle' | 'uploading' | 'offline' | 'wifi' | 'full' | 'error';
  ownerId?: string;
  done?: number;
  total?: number;
  message?: string;
}
export const useUploads = create<UploadStatus>()(() => ({ state: 'idle' }));

interface Job {
  kind: RecordingKind;
  record: Match | PracticeSession;
}

const MAX_RETRY_MS = 30 * 60_000;
const failures = new Map<string, { count: number; retryAt: number }>();
let running = false;

/** Recordings that should be in the cloud, have parts missing there, and have those parts here. Newest first. */
export async function pendingUploads(): Promise<Job[]> {
  const s = useAppStore.getState();
  const wanted: Job[] = [
    ...Object.values(s.matches).filter((m) => m.status !== 'live').map((record) => ({ kind: 'match' as const, record })),
    ...Object.values(s.sessions).filter((x) => x.endedAt).map((record) => ({ kind: 'session' as const, record })),
  ].filter((j) => j.record.cloudCopy === 'keep' && j.record.video.some((v) => !v.remotePath));
  const here = await Promise.all(
    wanted.map(async (j) => {
      const missing = j.record.video.filter((v) => !v.remotePath);
      const sizes = await Promise.all(missing.map((v) => segmentByteSize(v, j.record.id)));
      return sizes.every((n) => n !== null);
    }),
  );
  return wanted.filter((_, i) => here[i]).sort((a, b) => b.record.updatedAt.localeCompare(a.record.updatedAt));
}

/** Upload one recording if anything is waiting. Called regularly; does nothing while one is running. */
export async function uploadPass(options: { retryNow?: boolean } = {}): Promise<void> {
  if (running) return;
  running = true;
  try {
    if (options.retryNow) failures.clear();
    const jobs = await pendingUploads();
    if (jobs.length === 0) {
      useUploads.setState({ state: 'idle' }, true);
      return;
    }
    const gate = await uploadGate();
    if (gate !== 'ok') {
      useUploads.setState({ state: gate, total: jobs.length }, true);
      return;
    }
    const job = jobs.find((j) => (failures.get(j.record.id)?.retryAt ?? 0) <= Date.now());
    if (!job) return; // keep showing why the last one failed until it is retried
    await uploadOne(job);
  } finally {
    running = false;
  }
}

async function uploadOne({ kind, record }: Job): Promise<void> {
  const total = record.video.filter((v) => !v.remotePath).length;
  useUploads.setState({ state: 'uploading', ownerId: record.id, done: 0, total }, true);
  try {
    await backupVideo(kind, record.id, record.video, (done, n) => useUploads.setState({ state: 'uploading', ownerId: record.id, done, total: n }, true));
    failures.delete(record.id);
    useUploads.setState({ state: 'idle' }, true);
  } catch (e) {
    const count = (failures.get(record.id)?.count ?? 0) + 1;
    failures.set(record.id, { count, retryAt: Date.now() + backoffMs(count + 3, MAX_RETRY_MS) });
    useUploads.setState({ state: e instanceof CloudFullError ? 'full' : 'error', ownerId: record.id, message: e instanceof Error ? e.message : 'The upload failed.' }, true);
  }
}

let cleaning = false;

/** Remove the video of deleted matches and sessions, here and in the cloud. */
export async function emptyMediaTrash(signedInAs: string | null): Promise<void> {
  if (cleaning) return;
  cleaning = true;
  try {
    for (const item of useAppStore.getState().mediaTrash) {
      const s = useAppStore.getState();
      const update = (patch: typeof item | null) => s.setMediaTrash((t) => t.flatMap((x) => (x.ownerId !== item.ownerId ? [x] : patch ? [patch] : [])));
      if (s.matches[item.ownerId] || s.sessions[item.ownerId]) {
        update(null); // it came back: keep its video
        continue;
      }
      const localDue = Date.parse(item.localAfter) <= Date.now();
      if (localDue) await deleteOwner(item.ownerId);
      // Without an account there is nothing in the cloud; otherwise wait until its owner is signed in.
      const cloudDone = item.cloudDone || s.sync.accountId === null || (signedInAs === s.sync.accountId && (await purgeCloud(item.ownerId).then(() => true, () => false)));
      if (localDue && cloudDone) update(null);
      else if (cloudDone !== Boolean(item.cloudDone)) update({ ...item, cloudDone });
    }
  } finally {
    cleaning = false;
  }
}
