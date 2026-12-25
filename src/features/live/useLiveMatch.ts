/**
 * Everything the live match screen needs: score, clock, automatic point detection,
 * voice commands, sounds and haptics. The screen itself only renders.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LivePointDetector } from '@/domain/detection/points';
import { answer, ask, dropReplayed, EMPTY_QUEUE, isDoubleTap, needsReminder, PromptQueue, Question, remind } from '@/domain/detection/promptQueue';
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
  // Questions waiting for an answer. The ref is what callbacks read: a double tap or a voice command
  // can arrive before React has re-rendered.
  const queue = useRef<PromptQueue>(EMPTY_QUEUE);
  const [waiting, setWaiting] = useState<readonly Question[]>([]);
  const setQueue = useCallback((next: PromptQueue) => {
    queue.current = next;
    setWaiting(next.waiting);
  }, []);
  const [inRally, setInRally] = useState(false);
  const [level, setLevel] = useState(0);
  // The fault called for the rally being played. It moves onto the question when that rally ends.
  const [secondServe, showSecondServe] = useState(false);
  const faultCalled = useRef(false);
  const setSecondServe = useCallback((on: boolean) => {
    faultCalled.current = on;
    showSecondServe(on);
  }, []);
  const detector = useRef(new LivePointDetector());

  // Stable recording clock (persisted on the match so a restart keeps timestamps aligned).
  const [openedAt] = useState(() => Date.now());
  const clockStartMs = match?.clockStartMs ?? openedAt;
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
    (winner: Side, details: PointDetails = {}, by: 'tap' | 'voice' = 'tap') => {
      const m = store.getState().matches[matchId];
      // Answering a question puts the next buttons under the same finger: one tap, one point.
      if (!m || (by === 'tap' && isDoubleTap(queue.current, Date.now()))) return;
      const prevEnd = [...m.points].reverse().find((p) => p.endT !== undefined)?.endT ?? 0;
      let timing: Pick<Point, 'startT' | 'endT' | 'autoDetected' | 'rallyLength'> = {};
      const source = queue.current.waiting[0];
      if (source) {
        timing = { startT: source.startT, endT: source.endT, autoDetected: true, rallyLength: source.rallyEstimate };
      } else if (recording) {
        const endT = Math.max(0, now() - TAP_DELAY_SECONDS);
        timing = { startT: Math.max(prevEnd, endT - TAP_POINT_SECONDS), endT };
      }
      const serve: ServeResult | undefined = details.serve ?? ((source ? source.secondServe : faultCalled.current) ? (details.outcome === 'doubleFault' ? 'double' : 'second') : undefined);
      store.getState().addPoint(matchId, { winner, ...details, serve, ...timing });
      if (source) setQueue(answer(queue.current, Date.now()));
      // Scored without waiting to be asked: don't ask about that rally as well.
      else detector.current.reset();
      if (!source) setSecondServe(false);
      announce();
    },
    [matchId, recording, now, announce, store, setQueue, setSecondServe],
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
      if (needsReminder(queue.current, Date.now())) {
        queue.current = remind(queue.current);
        buzz('warning');
        playSound('ask');
        announceScore('Who won the point?');
      }
      detector.current.tick(now()).forEach((e) => {
        if (e.type !== 'pointEnd') return;
        const m = store.getState().matches[matchId];
        if (!m || replay(m.format, m.firstServer, m.points).state.winner) return;
        setInRally(false);
        setQueue(ask(queue.current, { ...e.point, secondServe: faultCalled.current }, Date.now()));
        setSecondServe(false);
        buzz('select');
        playSound('ask');
        announceScore('Point. Who won?');
      });
      setInRally(detector.current.inRally);
    }, 250);
    return () => clearInterval(id);
  }, [settings.autoDetectPoints, recording, now, matchId, store, setQueue, setSecondServe]);

  const dismissPending = useCallback((by: 'tap' | 'voice' = 'tap') => {
    if (by === 'tap' && isDoubleTap(queue.current, Date.now())) return;
    if (queue.current.waiting.length > 0) setQueue(answer(queue.current, Date.now()));
  }, [setQueue]);

  // Voice commands.
  const onTranscript = useCallback(
    (text: string) => {
      const cmd = parseMatchCommand(text, names.opp);
      if (!cmd) return;
      switch (cmd.type) {
        case 'point':
          scorePoint(cmd.winner, cmd.outcome ? { outcome: cmd.outcome } : {}, 'voice');
          break;
        case 'undo':
          undo();
          break;
        case 'fault':
          setSecondServe(true);
          playSound('fault');
          break;
        case 'notAPoint':
          dismissPending('voice');
          break;
        case 'let':
          // A let is replayed: that rally doesn't count.
          setQueue(dropReplayed(queue.current, now(), Date.now()));
          playSound('let');
          setSecondServe(false);
          break;
        default:
          break;
      }
    },
    [names, scorePoint, undo, dismissPending, matchId, store, now, setQueue, setSecondServe],
  );
  const voice = useVoiceCommands(settings.voiceCommands && match?.status === 'live', onTranscript);

  const onSegment = useCallback((seg: VideoSegment) => store.getState().addMatchSegment(matchId, seg), [matchId, store]);

  return {
    match,
    result,
    names,
    /** The question on screen, and how many are waiting in all. */
    pending: waiting[0] ?? null,
    waitingCount: waiting.length,
    dismissPending,
    now,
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
