import { useEffect, useState } from 'react';
import { VisionResult } from '@/domain/vision';
import { loadBallTrack } from '@/lib/cloud/vision';
import { useAppStore } from '@/store/useAppStore';

const NO_BALL: VisionResult['ball'] = [];

export interface ReviewVision {
  result: VisionResult | undefined;
  /** The full ball track, which arrives after the rest (it is large). */
  ball: VisionResult['ball'];
}

/** The analysis to draw over a match: `shared` for a coach's link, otherwise this device's own. */
export function useVision(matchId: string, shared?: VisionResult): ReviewVision {
  const own = useAppStore((s) => s.vision[matchId]?.result);
  const result = shared ?? own;
  const [loaded, setLoaded] = useState<VisionResult['ball']>(NO_BALL);
  const inline = result?.ball.length ? result.ball : null;
  const mustLoad = Boolean(own) && !shared && !inline;

  useEffect(() => {
    if (!mustLoad) return;
    let alive = true;
    loadBallTrack(matchId)
      .then((b) => alive && setLoaded(b))
      // Offline: court lines and bounces still draw, only the trail is missing.
      .catch((e) => console.warn('Ball track not loaded', e));
    return () => {
      alive = false;
    };
  }, [matchId, mustLoad]);

  return { result, ball: inline ?? loaded };
}
