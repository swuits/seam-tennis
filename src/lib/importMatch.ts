/**
 * Import a recorded match: create the match, keep a copy of the video in Seam's folder, then
 * upload it and let Seam Vision score it. The phone keeps the video for playback; the cloud
 * copy only exists while the worker reads it.
 */
import { analyseMatch } from '@/lib/cloud/vision';
import { PickedVideo, probeDuration } from '@/lib/video/pickVideo';
import { saveSegment } from '@/lib/video/videoStore';
import { MatchFormat, Side, Match } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';

export interface ImportInput {
  video: PickedVideo;
  myName: string;
  opponentName: string;
  format: MatchFormat;
  firstServer: Side;
  surface?: Match['surface'];
  location?: string;
}

export const UNREADABLE_VIDEO = 'Seam couldn’t read that video. Try exporting it again as .mp4 or .mov.';

export async function importRecordedMatch(input: ImportInput): Promise<Match> {
  const store = useAppStore.getState();
  const match = store.createMatch({
    myName: input.myName.trim() || 'Me',
    opponentName: input.opponentName.trim(),
    format: input.format,
    firstServer: input.firstServer,
    surface: input.surface,
    location: input.location?.trim() || undefined,
  });
  try {
    // Measure the picked file before it's moved (on the web the saved copy is an IndexedDB key, not playable).
    const duration = input.video.durationSec ?? (await probeDuration(input.video.uri));
    if (!duration) throw new Error(UNREADABLE_VIDEO);
    const uri = await saveSegment(match.id, 0, input.video.uri);
    store.addMatchSegment(match.id, { index: 0, uri, offset: 0, duration });
    // Not live: nobody is scoring it by hand. Auto-scoring sets "finished" once it has a winner.
    store.mutateMatch(match.id, (m) => ({ ...m, status: 'finished', source: 'imported', updatedAt: new Date().toISOString() }));
  } catch (e) {
    store.deleteMatch(match.id);
    throw e;
  }
  // Errors (not signed in, offline…) are shown on the match page, which has a retry button.
  analyseMatch(match.id).catch(() => undefined);
  return useAppStore.getState().matches[match.id];
}
