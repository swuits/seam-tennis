import { RenderPlan } from '@/domain/exportPlan';

/** Address of each part the plan uses, by the part's index. */
export type Sources = Record<number, string>;

export interface RenderOptions {
  /** 0 to 1. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export interface RenderedVideo {
  /** A file on the phone, or a blob: address in the browser. */
  uri: string;
  bytes: number;
  /** Browser only. */
  blob?: Blob;
}

export type RenderVideo = (plan: RenderPlan, sources: Sources, options?: RenderOptions) => Promise<RenderedVideo>;

export class ExportCancelled extends Error {
  constructor() {
    super('Cancelled.');
  }
}
