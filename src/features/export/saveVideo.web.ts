import { RenderedVideo } from './types';

export const SAVE_LABEL = 'Download';

export async function saveVideo(video: RenderedVideo, name: string): Promise<void> {
  Object.assign(document.createElement('a'), { href: video.uri, download: name }).click();
}
