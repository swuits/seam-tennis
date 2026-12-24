/**
 * Watches how the phone is placed. Looks for the court every few seconds until the framing is
 * right, then stops looking (it costs battery) and only watches for the phone being knocked.
 */
import { Accelerometer } from 'expo-sensors';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { CourtView, findCourtInSlices, GreyImage } from '@/domain/capture/court';
import { checkFraming, Framing, Motion, movedBy } from '@/domain/capture/framing';

const MOTION_EVERY_MS = 250;
const MOTION_KEPT = 8;
const LOOK_EVERY_MS = 2500;
/** Good twice in a row, so one lucky look doesn't end the check. */
const LOOKS_NEEDED = 2;
const KNOCKED_DEG = 3;
const GOOD_NEWS_MS = 5000;

export interface FramingState {
  /** There is something to tell the player. */
  show: boolean;
  framing: Framing;
  /** The framing was right and the phone has not moved since. */
  settled: boolean;
  /** It was right, then the phone moved. */
  knocked: boolean;
}

interface Options {
  enabled: boolean;
  mode: 'setup' | 'watch';
  /** A small grey picture from the camera, or null when there isn't one yet. Must be stable. */
  look: (() => Promise<GreyImage | null>) | null;
  canZoomOut: boolean;
}

export function useFraming({ enabled, mode, look, canZoomOut }: Options): FramingState {
  const [motion, setMotion] = useState<readonly Motion[]>([]);
  const [view, setView] = useState<CourtView | null | undefined>(undefined);
  const [settled, setSettled] = useState(false);
  const [knocked, setKnocked] = useState(false);
  const rest = useRef<Motion | null>(null);

  const framing = useMemo(() => checkFraming({ view: look ? view : 'blind', motion, canZoomOut }), [look, view, motion, canZoomOut]);
  const framingNow = useRef(framing);
  const motionNow = useRef(motion);
  useEffect(() => {
    framingNow.current = framing;
    motionNow.current = motion;
  });

  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;
    Accelerometer.setUpdateInterval(MOTION_EVERY_MS);
    const sub = Accelerometer.addListener(({ x, y, z }) => setMotion((all) => [...all.slice(1 - MOTION_KEPT), { x, y, z }]));
    return () => sub.remove();
  }, [enabled]);

  const looking = enabled && !settled && (mode === 'setup' || knocked);
  useEffect(() => {
    if (!looking || !look) return;
    let cancelled = false;
    let good = 0;
    let timer: ReturnType<typeof setTimeout>;
    const next = async (): Promise<void> => {
      try {
        const picture = await look();
        if (cancelled) return;
        if (picture) {
          const found = await findCourtInSlices(picture);
          if (cancelled) return;
          setView(found);
          // Judge this look together with the motion sensor, once React has caught up.
          await new Promise((resolve) => setTimeout(resolve, 50));
          good = found && framingNow.current.issue === null ? good + 1 : 0;
        }
      } catch {
        // The camera was busy; look again.
      }
      if (cancelled) return;
      if (good >= LOOKS_NEEDED) {
        rest.current = motionNow.current[motionNow.current.length - 1] ?? null;
        setKnocked(false);
        setSettled(true);
      } else {
        timer = setTimeout(next, LOOK_EVERY_MS);
      }
    };
    timer = setTimeout(next, LOOK_EVERY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [looking, look]);

  // Play has started without a perfect framing: the way the phone stands now is the reference.
  useEffect(() => {
    if (mode === 'watch') rest.current ??= motionNow.current[motionNow.current.length - 1] ?? null;
  }, [mode]);

  // Knocked: every recent reading disagrees with how the phone was resting.
  const resting = settled || mode === 'watch';
  useEffect(() => {
    const from = rest.current;
    if (!resting || !from || motion.length < MOTION_KEPT) return;
    if (!motion.every((m) => movedBy(from, m) > KNOCKED_DEG)) return;
    rest.current = look ? null : motion[motion.length - 1];
    setKnocked(true);
    setSettled(false);
    setView(undefined);
  }, [resting, motion, look]);

  // Leave the good news up for a moment, then get out of the way.
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (!settled && !(knocked && !look)) return;
    const timer = setTimeout(() => (settled ? setQuiet(true) : setKnocked(false)), GOOD_NEWS_MS);
    return () => {
      clearTimeout(timer);
      setQuiet(false);
    };
  }, [settled, knocked, look]);

  const show = enabled && (settled ? !quiet : mode === 'setup' || knocked);
  return { show, framing, settled, knocked };
}
