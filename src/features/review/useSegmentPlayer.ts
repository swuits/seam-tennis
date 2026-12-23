/**
 * Plays a recording made of several segments as if it were one continuous video.
 * Callers work in "match time" (seconds from the start of recording).
 */
import { useEventListener } from 'expo';
import { useVideoPlayer } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { VideoSegment } from '@/domain/types';
import { locate } from '@/domain/video';
import { signedUrl } from '@/lib/cloud/videoCloud';
import { resolvePlayable } from '@/lib/video/videoStore';

async function sourceFor(seg: VideoSegment, ownerId?: string): Promise<string | null> {
  const local = await resolvePlayable(seg, ownerId);
  if (local) return local;
  return seg.remotePath ? signedUrl(seg.remotePath) : null;
}

export function useSegmentPlayer(segments: VideoSegment[], startAt = 0, ownerId?: string) {
  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.1;
    p.loop = false;
  });
  const sorted = useRef<VideoSegment[]>([]);
  sorted.current = [...segments].sort((a, b) => a.offset - b.offset);
  const [current, setCurrent] = useState<VideoSegment | null>(null);
  const [time, setTime] = useState(startAt);
  const [error, setError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const loading = useRef<Promise<void> | null>(null);
  const currentRef = useRef<VideoSegment | null>(null);

  const load = useCallback(
    async (seg: VideoSegment, localT: number, autoplay: boolean) => {
      const src = await sourceFor(seg, ownerId);
      if (!src) {
        setError('This part of the video is not on this device. Back it up from the device that recorded it.');
        return;
      }
      setError(null);
      await player.replaceAsync(src);
      currentRef.current = seg;
      setCurrent(seg);
      player.currentTime = localT;
      if (autoplay) player.play();
    },
    [player, ownerId],
  );

  /** Seek to a match time, switching segment if needed. */
  const seek = useCallback(
    async (t: number, opts: { play?: boolean } = {}) => {
      const loc = locate(sorted.current, Math.max(0, t));
      if (!loc) return;
      setTime(loc.segment.offset + loc.localT);
      const autoplay = opts.play ?? player.playing;
      if (currentRef.current?.index !== loc.segment.index) {
        loading.current = load(loc.segment, loc.localT, autoplay);
        await loading.current;
        loading.current = null;
      } else {
        player.currentTime = loc.localT;
        if (opts.play) player.play();
      }
    },
    [load, player],
  );

  useEffect(() => {
    if (segments.length && !currentRef.current) seek(startAt, { play: false }).catch(() => setError('Could not load the video.'));
    // Only on first availability of segments.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments.length]);

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const seg = currentRef.current;
    if (seg && !loading.current) setTime(seg.offset + currentTime);
  });

  useEventListener(player, 'playingChange', ({ isPlaying: playing }) => setIsPlaying(playing));

  useEventListener(player, 'playToEnd', () => {
    const seg = currentRef.current;
    if (!seg) return;
    const next = sorted.current.find((s) => s.offset > seg.offset);
    if (next) load(next, 0, true).catch(() => setError('Could not load the next part of the video.'));
  });

  useEventListener(player, 'statusChange', ({ status, error: e }) => {
    if (status === 'error') setError(e?.message ?? 'The video could not be played.');
  });

  return { player, time, seek, current, error, isPlaying };
}
