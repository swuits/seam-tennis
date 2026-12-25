import { useEffect, useRef, useState } from 'react';
import { RenderPlan } from '@/domain/exportPlan';
import { VideoSegment } from '@/domain/types';
import { renderVideo } from './renderer';
import { sourcesFor } from './sources';
import { ExportCancelled, RenderedVideo } from './types';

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
