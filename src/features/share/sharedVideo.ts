/** What a share link's viewer needs to watch: playable parts, the analysis, and links to a moment. */
import { z } from 'zod';
import { VideoSegment } from '@/domain/types';
import { VisionResult } from '@/domain/vision';
import { resultShape } from '@/lib/cloud/vision';
import { webBaseUrl } from '@/lib/supabase';

/** The server's links last an hour; fetch new ones well before, so a long review never stops. */
export const REFRESH_MS = 45 * 60 * 1000;

const response = z.object({
  segments: z.array(z.object({ index: z.number(), offset: z.number(), duration: z.number().optional(), url: z.string().url() })),
  analysis: z.string().url().nullish(),
});

export interface SharedVideo {
  segments: VideoSegment[];
  vision?: VisionResult;
}

/** The overlays are an extra: whatever goes wrong here, the video must still play. */
async function fetchAnalysis(url: string): Promise<VisionResult | undefined> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`status ${res.status}`);
    return resultShape.parse(await res.json()) as unknown as VisionResult;
  } catch (e) {
    console.warn('Shared analysis not loaded', e);
    return undefined;
  }
}

export async function fetchSharedVideo(token: string, opts: { withAnalysis?: boolean } = {}): Promise<SharedVideo> {
  const res = await fetch(`${webBaseUrl()}/api/share-video?token=${encodeURIComponent(token)}`);
  if (!res.ok) throw new Error('Could not load the video.');
  const { segments, analysis } = response.parse(await res.json());
  return {
    segments: segments.map((s) => ({ index: s.index, offset: s.offset, duration: s.duration, uri: s.url })),
    vision: analysis && opts.withAnalysis !== false ? await fetchAnalysis(analysis) : undefined,
  };
}

export const momentLink = (token: string, t: number): string => `${webBaseUrl()}/share/${token}?t=${Math.round(t * 10) / 10}`;

/** Start time from a link's `t` parameter; anything odd starts at the beginning. */
export function startFrom(param: string | undefined): number {
  const t = Number(param);
  return Number.isFinite(t) && t > 0 ? t : 0;
}
