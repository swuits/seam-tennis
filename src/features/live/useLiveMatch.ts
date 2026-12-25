/**
 * Everything the live match screen needs: score, clock, automatic point detection,
 * voice commands, sounds and haptics. The screen itself only renders.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DetectedPoint, LivePointDetector } from '@/domain/detection/points';
import { replay } from '@/domain/scoring';
import { pointSound } from '@/domain/sounds';
import { scoreCall } from '@/domain/speech';
import { Point, ServeResult, Side, VideoSegment } from '@/domain/types';
import { parseMatchCommand } from '@/domain/voice';
import { announceScore, buzz } from '@/lib/feedback';
import { isSounding, playSound } from '@/lib/sounds';
import { useVoiceCommands } from '@/lib/useVoiceCommands';
import { useAppStore } from '@/store/useAppStore';
import { PointDetails } from '@/components/match/ScoringPad';

/** Typical point length used to estimate the start of a tapped point. */
const TAP_POINT_SECONDS = 12;
/** People tap a moment after the ball dies. */
const TAP_DELAY_SECONDS = 1;

export function useLiveMatch(matchId: string, recording: boolean) {
  const match = useAppStore((s) => s.matches[matchId]);
  const settings = useAppStore((s) => s.settings);
  const store = useAppStore;
  const [pending, setPending] = useState<DetectedPoint | null>(null);
  const [inRally, setInRally] = useState(false);
  const [level, setLevel] = useState(0);
  const [secondServe, setSecondServe] = useState(false);
  const detector = useRef(new LivePointDetector());

  // Stable recording clock (persisted on the match so a restart keeps timestamps aligned).
  const clockStartMs = useMemo(() => match?.clockStartMs ?? Date.now(), [match?.clockStartMs]);
  useEffect(() => {
    if (match && match.clockStartMs === undefined) {
      store.getState().mutateMatch(matchId, (m) => ({ ...m, clockStartMs }));
    }
  }, [match, matchId, clockStartMs, store]);
  const now = useCallback(() => (Date.now() - clockStartMs) / 1000, [clockStartMs]);

  const names = useMemo(() => ({ me: match?.myName ?? 'Me', opp: match?.opponentName ?? 'Opponent' }), [match?.myName, match?.opponentName]);
  const result = useMemo(() => (match ? replay(match.format, match.firstServer, match.points) : null), [match]);

  const announce = useCallback(() => {
    const m = store.getState().matches[matchId];
    if (!m) return;
    const state = replay(m.format, m.firstServer, m.points).state;
    playSound(pointSound(state));
    announceScore(scoreCall(state, m.format, names));
    buzz(state.lastEvent === 'match' || state.lastEvent === 'set' ? 'set' : state.lastEvent === 'game' ? 'game' : 'point');
  }, [matchId, names, store]);

  const scorePoint = useCallback(
    (winner: Side, details: PointDetails = {}, detected?: DetectedPoint | null) => {
      const m = store.getState().matches[matchId];
      if (!m) return;
      const prevEnd = [...m.points].reverse().find((p) => p.endT !== undefined)?.endT ?? 0;
      let timing: Pick<Point, 'startT' | 'endT' | 'autoDetected' | 'rallyLength'> = {};
      const source = detected ?? pending;
      if (source) {
        timing = { startT: source.startT, endT: source.endT, autoDetected: true, rallyLength: source.rallyEstimate };
      } else if (recording) {
        const endT = Math.max(0, now() - TAP_DELAY_SECONDS);
        timing = { startT: Math.max(prevEnd, endT - TAP_POINT_SECONDS), endT };
      }
      const serve: ServeResult | undefined = details.serve ?? (secondServe ? (details.outcome === 'doubleFault' ? 'double' : 'second') : undefined);
      store.getState().addPoint(matchId, { winner, ...details, serve, ...timing });
      setPending(null);
      setSecondServe(false);
      detector.current.reset();
      announce();
    },
    [matchId, pending, recording, now, secondServe, announce, store],
  );

  const undo = useCallback(() => {
    store.getState().undoPoint(matchId);
    buzz('warning');
    const m = store.getState().matches[matchId];
    playSound('undo');
    if (m) announceScore(`Undone. ${scoreCall(replay(m.format, m.firstServer, m.points).state, m.format, names)}`);
  }, [matchId, names, store]);

  // Live detection: strikes come from the recorder (web) and are segmented here.
  const onStrike = useCallback((t: number) => {
    if (isSounding()) return; // The microphone is hearing Seam, not a shot.
    detector.current.strike(t).forEach((e) => {
      if (e.type === 'rallyStart') setInRally(true);
    });
  }, []);

  useEffect(() => {
    if (!settings.autoDetectPoints || !recording) return;
    const id = setInterval(() => {
      detector.current.tick(now()).forEach((e) => {
        if (e.type !== 'pointEnd') return;
        setInRally(false);
        setPending(e.point);
        buzz('select');
        playSound('ask');
        announceScore('Point. Who won?');
      });
      setInRally(detector.current.inRally);
    }, 250);
    return () => clearInterval(id);
  }, [settings.autoDetectPoints, recording, now]);

  // Voice commands.
  const onTranscript = useCallback(
    (text: string) => {
      const cmd = parseMatchCommand(text, names.opp);
      if (!cmd) return;
      switch (cmd.type) {
        case 'point':
          scorePoint(cmd.winner, cmd.outcome ? { outcome: cmd.outcome } : {});
          break;
        case 'undo':
          undo();
          break;
        case 'fault':
          setSecondServe(true);
          playSound('fault');
          break;
        case 'let':
          playSound('let');
          setSecondServe(false);
          break;
        default:
          break;
      }
    },
    [names, scorePoint, undo],
  );
  const voice = useVoiceCommands(settings.voiceCommands && match?.status === 'live', onTranscript);

  const onSegment = useCallback((seg: VideoSegment) => store.getState().addMatchSegment(matchId, seg), [matchId, store]);

  return {
    match,
    result,
    names,
    pending,
    dismissPending: () => {
      setPending(null);
      detector.current.reset();
    },
    inRally,
    level,
    setLevel,
    secondServe,
    setSecondServe,
    scorePoint,
    undo,
    onStrike,
    onSegment,
    clockStartMs,
    voice,
    settings,
  };
}
