import * as Sharing from 'expo-sharing';
import { RenderedVideo } from './types';

export const SAVE_LABEL = 'Save or share';

/** Opens the share sheet: TikTok, Instagram, YouTube, Photos, Files … */
export async function saveVideo(video: RenderedVideo, _name: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing files is not available on this device.');
  await Sharing.shareAsync(video.uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4' });
}
