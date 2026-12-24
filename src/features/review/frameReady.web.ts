import { VideoPlayer } from 'expo-video';

export const stageId = (slot: number): string => `seam-review-stage-${slot}`;

/**
 * expo-video's web player doesn't report "ready" again when its source is replaced, so ask the
 * <video> element itself: HAVE_CURRENT_DATA (2) means the frame at the current time is decoded.
 */
export function isFrameReady(_player: VideoPlayer, slot: number): boolean {
  const video = document.getElementById(stageId(slot))?.querySelector('video');
  return Boolean(video && video.readyState >= 2 && !video.seeking);
}
