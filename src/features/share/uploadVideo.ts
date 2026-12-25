import { File } from 'expo-file-system';
import { RenderedVideo } from '@/features/export/types';
import { requireSupabase } from '@/lib/supabase';

/** Send a finished file to the owner's cloud folder. iOS carries on while Seam is in the background. */
export async function uploadVideo(path: string, video: RenderedVideo): Promise<void> {
  const { data, error } = await requireSupabase().storage.from('videos').createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw new Error(`Upload could not start: ${error?.message ?? 'unknown error'}`);
  const res = await new File(video.uri).createUploadTask(data.signedUrl, { httpMethod: 'PUT', headers: { 'content-type': 'video/mp4' }, sessionType: 'background' }).uploadAsync();
  if (res.status < 200 || res.status >= 300) throw new Error(`Upload failed (${res.status}). Check your connection and try again.`);
}

export function discardVideo(video: RenderedVideo): void {
  const file = new File(video.uri);
  if (file.exists) file.delete();
}
