import { RenderedVideo } from '@/features/export/types';
import { requireSupabase } from '@/lib/supabase';

export async function uploadVideo(path: string, video: RenderedVideo): Promise<void> {
  if (!video.blob) throw new Error('The video is missing.');
  const files = requireSupabase().storage.from('videos');
  const { data, error } = await files.createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw new Error(`Upload could not start: ${error?.message ?? 'unknown error'}`);
  const res = await files.uploadToSignedUrl(path, data.token, video.blob, { contentType: 'video/mp4' });
  if (res.error) throw new Error(`Upload failed: ${res.error.message}`);
}

export const discardVideo = (video: RenderedVideo): void => URL.revokeObjectURL(video.uri);
