/** Connects two expo-video players to a SegmentDeck and exposes its state to React. */
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoPlayer } from 'expo-video';
import { useCallback, useEffect, useState } from 'react';
import { VideoSegment } from '@/domain/types';
import { signedUrl } from '@/lib/cloud/videoCloud';
import { resolvePlayable } from '@/lib/video/videoStore';
import { isFrameReady } from './frameReady';
import { SegmentDeck, SlotId } from './segmentDeck';

/** While a finger is on the scrubber, land on a nearby frame instead of decoding the exact one. */
const SCRUB_TOLERANCE_SEC = 0.25;

const setup = (p: VideoPlayer): void => {
  p.timeUpdateEventInterval = 0.1;
  p.loop = false;
};

async function sourceFor(seg: VideoSegment, ownerId?: string): Promise<string | null> {
  const local = await resolvePlayable(seg, ownerId);
  if (local) return local;
  return seg.remotePath ? signedUrl(seg.remotePath) : null;
}

/** Fast, approximate seeking while dragging; exact again when it ends. */
function setPlayerScrubbing(p: VideoPlayer, on: boolean): void {
  const tolerance = on ? SCRUB_TOLERANCE_SEC : 0;
  p.seekTolerance = { toleranceBefore: tolerance, toleranceAfter: tolerance };
  p.scrubbingModeOptions = { scrubbingModeEnabled: on };
}

export function useSegmentPlayer(segments: VideoSegment[], startAt = 0, ownerId?: string) {
  const first = useVideoPlayer(null, setup);
  const second = useVideoPlayer(null, setup);
  const [active, setActive] = useState<SlotId>(0);
  const [time, setTime] = useState(startAt);
  const [error, setError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [deck] = useState(
    () =>
      new SegmentDeck([first, second], {
        source: (seg) => sourceFor(seg, ownerId),
        isReady: (id) => isFrameReady(id === 0 ? first : second, id),
        onActive: setActive,
        onTime: setTime,
        onPlaying: setIsPlaying,
        onError: setError,
      }),
  );

  useEffect(() => {
    deck.setSegments(segments);
    if (segments.length && !deck.hasVideo()) void deck.seek(startAt, { play: false });
    // `startAt` only matters when the video first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck, segments]);
  useEffect(() => () => deck.dispose(), [deck]);

  useEventListener(first, 'timeUpdate', (e) => deck.timeUpdate(0, e.currentTime));
  useEventListener(second, 'timeUpdate', (e) => deck.timeUpdate(1, e.currentTime));
  useEventListener(first, 'playingChange', (e) => deck.playingChange(0, e.isPlaying));
  useEventListener(second, 'playingChange', (e) => deck.playingChange(1, e.isPlaying));
  useEventListener(first, 'playToEnd', () => void deck.ended(0));
  useEventListener(second, 'playToEnd', () => void deck.ended(1));
  useEventListener(first, 'statusChange', (e) => e.status === 'error' && deck.failed(0, e.error?.message));
  useEventListener(second, 'statusChange', (e) => e.status === 'error' && deck.failed(1, e.error?.message));

  const seek = useCallback((t: number, opts?: { play?: boolean }) => deck.seek(t, opts), [deck]);
  const play = useCallback(() => deck.play(), [deck]);
  const pause = useCallback(() => deck.pause(), [deck]);
  const now = useCallback(() => deck.now(), [deck]);
  const setRate = useCallback((x: number) => deck.setRate(x), [deck]);
  const setUpcoming = useCallback((t: number | null) => deck.setUpcoming(t), [deck]);
  const setScrubbing = useCallback((on: boolean) => [first, second].forEach((p) => setPlayerScrubbing(p, on)), [first, second]);

  return { players: [first, second], active, time, now, seek, setUpcoming, play, pause, setRate, setScrubbing, error, isPlaying };
}
