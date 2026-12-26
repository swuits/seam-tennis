import { VideoSegment } from '@/domain/types';
import { signedUrl } from '@/lib/cloud/videoCloud';
import { resolvePlayable } from '@/lib/video/videoStore';

/** Where a part can be read from: this device if it is here, otherwise the owner's backup. */
export async function sourceFor(seg: VideoSegment, ownerId?: string): Promise<string | null> {
  const local = await resolvePlayable(seg, ownerId);
  if (local) return local;
  return seg.remotePath ? signedUrl(seg.remotePath) : null;
}
