/** Makes the video on the phone, in Seam's own native module (modules/seam-export). */
import { requireOptionalNativeModule } from 'expo';
import { File, Paths } from 'expo-file-system';
import { ExportCancelled, RenderVideo, Sources } from './types';

interface SeamExport {
  addListener(event: 'onProgress', listener: (e: { id: string; fraction: number }) => void): { remove(): void };
  render(id: string, planJson: string, sources: Record<string, string>, output: string): Promise<void>;
  cancel(id: string): void;
}
const native = requireOptionalNativeModule<SeamExport>('SeamExport');

export const isExportSupported = (): boolean => native !== null;

let count = 0;

/** The encoders read files, not web addresses, so parts that are only in the cloud are fetched first. */
async function toFiles(sources: Sources, id: string): Promise<{ files: Record<string, string>; fetched: File[] }> {
  const fetched: File[] = [];
  const entries: [string, string][] = [];
  for (const [part, uri] of Object.entries(sources)) {
    if (!/^https?:/.test(uri)) {
      entries.push([part, uri]);
      continue;
    }
    const file = new File(Paths.cache, `${id}-part-${part}.mp4`);
    fetched.push(file);
    await File.downloadFileAsync(uri, file, { idempotent: true });
    entries.push([part, file.uri]);
  }
  return { files: Object.fromEntries(entries), fetched };
}

export const renderVideo: RenderVideo = async (plan, sources, { onProgress, signal } = {}) => {
  if (!native) throw new Error('This version of the app can’t make videos yet. Install the newest one.');
  count += 1;
  const id = `seam-export-${Date.now()}-${count}`;
  const output = new File(Paths.cache, `${id}.mp4`);
  const progress = native.addListener('onProgress', (e) => {
    if (e.id === id) onProgress?.(e.fraction);
  });
  const cancel = (): void => native.cancel(id);
  signal?.addEventListener('abort', cancel);
  const { files, fetched } = await toFiles(sources, id).catch((e: unknown) => {
    progress.remove();
    throw e;
  });
  try {
    if (signal?.aborted) throw new ExportCancelled();
    await native.render(id, JSON.stringify(plan), files, output.uri);
    onProgress?.(1);
    return { uri: output.uri, bytes: output.size ?? 0 };
  } catch (e) {
    if (output.exists) output.delete();
    throw signal?.aborted ? new ExportCancelled() : e;
  } finally {
    progress.remove();
    signal?.removeEventListener('abort', cancel);
    fetched.filter((f) => f.exists).forEach((f) => f.delete());
  }
};
