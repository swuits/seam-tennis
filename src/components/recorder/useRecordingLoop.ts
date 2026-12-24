/**
 * Connects the recording loop to a screen: starts and stops it, waits in the background, writes
 * the crash journal, and lets the screen wait for the last part before it closes.
 */
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { RecordedPart, RecordingLoop } from '@/domain/capture/recordingLoop';
import { FLUSH_TIMEOUT_MS, freeIndex, noteIndex, registerRecording } from '@/lib/video/activeRecordings';
import { onInterruption } from '@/lib/video/cameraControl';
import { recoverRecordings } from '@/lib/video/recovery';
import { beginSegment, lastStoredIndex } from '@/lib/video/videoStore';
import { RecorderProps } from './types';

/** The camera needs a moment to restart after the app returns; recording too early fails. */
const CAMERA_RESTART_MS = 1000;
/** After the recorder closes, give the system time to finish the file before looking for it. */
const RECOVER_AFTER_MS = 2500;

export interface CapturedPart {
  uri: string;
  /** Epoch ms of the first frame, when the camera reports it. */
  firstFrameAt?: number;
  durationSec?: number;
  fps?: number;
}

export interface PartRecorder {
  record: (index: number) => Promise<CapturedPart | null | undefined>;
  stop: () => void;
  /** Move the finished part to permanent storage; returns where it lives. */
  store: (index: number, part: CapturedPart) => Promise<string>;
}

type Options = Pick<RecorderProps, 'ownerId' | 'active' | 'clockStartMs' | 'nextSegmentIndex' | 'onSegment' | 'onError' | 'onStatus'> & {
  /** The camera is open and allowed. */
  ready: boolean;
  camera: PartRecorder;
  /** False while video can't be saved because the phone is full. */
  hasRoom: boolean;
};

/** Browsers keep recording in a hidden tab; phones take the camera away. */
const PAUSES_IN_BACKGROUND = Platform.OS !== 'web';

/** Returns true once earlier video of this match has been checked and recording may begin. */
export function useRecordingLoop(options: Options): boolean {
  const { ownerId, active, nextSegmentIndex } = options;
  const [checkedOwner, setCheckedOwner] = useState<string | null>(null);
  const checked = checkedOwner === ownerId;
  const ready = options.ready && checked;
  const latest = useRef(options);
  const loop = useRef<RecordingLoop<CapturedPart> | null>(null);

  useEffect(() => {
    latest.current = options;
    loop.current?.reserveFrom(nextSegmentIndex);
  });

  // Reopening a match after a crash: put its lost parts back first, so new ones follow them.
  useEffect(() => {
    let cancelled = false;
    recoverRecordings()
      .catch(() => 0)
      // Whatever could not be recovered still holds its number.
      .then(() => lastStoredIndex(ownerId))
      .then((last) => noteIndex(ownerId, last))
      .catch(() => undefined)
      .then(() => !cancelled && setCheckedOwner(ownerId));
    return () => {
      cancelled = true;
    };
  }, [ownerId]);

  useEffect(() => {
    if (!ready) return;
    let usableFrom = PAUSES_IN_BACKGROUND && AppState.currentState === 'background' ? Number.POSITIVE_INFINITY : 0;
    let restart: ReturnType<typeof setTimeout> | undefined;
    // iOS has taken the camera away. Starting a recording then can crash the app, so don't try.
    let cameraTaken = false;
    const offsetOf = (at: number): number => (at - latest.current.clockStartMs) / 1000;

    // This loop keeps its own camera: after a reconnect the next loop gets a new one.
    const { camera } = latest.current;
    let replaced = false;

    const created = new RecordingLoop<CapturedPart>(
      {
        canRecord: () => Date.now() >= usableFrom && !cameraTaken && latest.current.hasRoom,
        record: async (index) => {
          const startedAt = Date.now();
          noteIndex(ownerId, index);
          await beginSegment(ownerId, { index, startedAt, offset: offsetOf(startedAt) });
          return camera.record(index);
        },
        stop: () => camera.stop(),
        save: async ({ index, data, startedAt, endedAt }: RecordedPart<CapturedPart>) => {
          const uri = await camera.store(index, data);
          const from = data.firstFrameAt ?? startedAt;
          latest.current.onSegment({ index, uri, offset: offsetOf(from), duration: data.durationSec ?? (endedAt - from) / 1000, ...(data.fps ? { fps: data.fps } : {}) });
        },
      },
      freeIndex(ownerId, latest.current.nextSegmentIndex),
      { onProblem: (m) => !replaced && latest.current.onError?.(m), onStatus: (s) => !replaced && latest.current.onStatus?.(s) },
    );
    loop.current = created;
    const unregister = registerRecording(ownerId, () => created.stop());

    const sub = AppState.addEventListener('change', (state) => {
      if (!PAUSES_IN_BACKGROUND) return;
      clearTimeout(restart);
      if (state === 'background') {
        usableFrom = Number.POSITIVE_INFINITY;
        return;
      }
      if (state === 'active') cameraTaken = false;
      if (state === 'active' && usableFrom === Number.POSITIVE_INFINITY) {
        usableFrom = Date.now() + CAMERA_RESTART_MS;
        restart = setTimeout(() => created.wake(), CAMERA_RESTART_MS);
      }
    });

    // A call or another app gave the camera back: carry on straight away.
    const offInterruption = onInterruption((interrupted, reason) => {
      // A call only takes the microphone; the camera keeps filming.
      cameraTaken = interrupted && reason !== 'call';
      if (!interrupted) created.wake();
    });

    return () => {
      sub.remove();
      offInterruption();
      clearTimeout(restart);
      loop.current = null;
      replaced = true;
      latest.current.onStatus?.('idle');
      const givenUp = new Promise<void>((resolve) => setTimeout(resolve, FLUSH_TIMEOUT_MS));
      void Promise.race([created.stop(), givenUp]).finally(() => {
        unregister();
        // If the camera closed before handing over the last part, pick it up from disk.
        setTimeout(() => recoverRecordings().catch(() => undefined), RECOVER_AFTER_MS);
      });
    };
  }, [ready, ownerId]);

  useEffect(() => {
    if (!ready) return;
    if (active) loop.current?.start();
    else void loop.current?.stop();
  }, [active, ready, ownerId]);

  return checked;
}
