import { RenderPlan } from '@/domain/exportPlan';
import { VideoSegment } from '@/domain/types';
import { sourceFor } from '@/features/review/videoSource';
import { Sources } from './types';

/** Finds the files a plan needs. Fails before any work is done if one is missing. */
export async function sourcesFor(plans: readonly RenderPlan[], video: readonly VideoSegment[], ownerId: string): Promise<Sources> {
  const needed = [...new Set(plans.flatMap((p) => p.cuts.map((c) => c.part)))];
  const found = await Promise.all(
    needed.map(async (index): Promise<[number, string]> => {
      const seg = video.find((v) => v.index === index);
      const uri = seg ? await sourceFor(seg, ownerId) : null;
      if (!uri) throw new Error('Part of this video isn’t on this device, and it isn’t backed up.');
      return [index, uri];
    }),
  );
  return Object.fromEntries(found);
}
