import { useEffect, useRef, useState } from 'react';
import { RenderPlan } from '@/domain/exportPlan';
import { VideoSegment } from '@/domain/types';
import { sourceFor } from '@/features/review/videoSource';
import { renderVideo } from './renderer';
import { ExportCancelled, RenderedVideo, Sources } from './types';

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

type State = { status: 'idle' } | { status: 'working'; progress: number } | { status: 'done'; video: RenderedVideo } | { status: 'error'; message: string };

export function useExport(video: readonly VideoSegment[], ownerId: string) {
  const [state, setState] = useState<State>({ status: 'idle' });
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);

  const start = async (plan: RenderPlan): Promise<void> => {
    job.current?.abort();
    const mine = new AbortController();
    job.current = mine;
    const show = (next: State): void => {
      if (job.current === mine) setState(next);
    };
    show({ status: 'working', progress: 0 });
    try {
      const done = await renderVideo(plan, await sourcesFor([plan], video, ownerId), {
        signal: mine.signal,
        onProgress: (progress) => show({ status: 'working', progress: Math.floor(progress * 100) / 100 }),
      });
      show({ status: 'done', video: done });
    } catch (e) {
      show(e instanceof ExportCancelled ? { status: 'idle' } : { status: 'error', message: e instanceof Error ? e.message : 'The video could not be made.' });
    }
  };
  const reset = (): void => {
    job.current?.abort();
    job.current = null;
    setState({ status: 'idle' });
  };
  return { state, start, reset };
}
