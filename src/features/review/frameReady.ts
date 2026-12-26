import { VideoPlayer } from 'expo-video';

/** Id of the view holding a player's video, so the web build can find its <video> element. */
export const stageId = (slot: number): string => `seam-review-stage-${slot}`;

/** Can this player show the frame it was asked for? */
export function isFrameReady(player: VideoPlayer, _slot: number): boolean {
  return player.status === 'readyToPlay';
}
