/**
 * Browser recorder: MediaRecorder writes a chunk to IndexedDB every second and rolls
 * over to a new segment every two minutes. The same mic stream feeds the live
 * ball-strike listener that powers automatic point detection.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GreyImage } from '@/domain/capture/court';
import { hasRoomForVideo, healthNotice } from '@/domain/capture/health';
import { CapturePlan, CaptureQuality, planCapture, QUALITY } from '@/domain/capture/quality';
import { FRAMING_WIDTH } from '@/lib/video/cameraControl';
import { listenForStrikes } from '@/lib/video/liveAudio.web';
import { usePhoneState } from '@/lib/video/usePhoneState';
import { recordingLock } from '@/lib/video/recovery';
import { finalizeSegment, saveChunk } from '@/lib/video/videoStore.web';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { FramingBadge } from './FramingBadge';
import { RecorderCapabilities, RecorderProps } from './types';
import { useFraming } from './useFraming';
import { PartRecorder, useRecordingLoop } from './useRecordingLoop';

/** Browsers don't offer more than 60 fps from a camera in practice. */
const WEB_QUALITIES: CaptureQuality[] = ['saver', 'standard', 'sharp'];

export const recorderCapabilities: RecorderCapabilities = { liveDetection: true, video: true, qualities: () => WEB_QUALITIES };

const MIME_CANDIDATES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

const pickMime = (): string => {
  if (typeof MediaRecorder === 'undefined') return '';
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
};

const CHUNK_MS = 1000;
const REOPEN_MS = 1500;

/** One MediaRecorder per part. Chunks are written to disk every second as they arrive. */
function mediaRecorderCamera(stream: MediaStream, ownerId: string, plan: CapturePlan, onWriteError: (message: string) => void): PartRecorder {
  const mimeType = pickMime();
  let recorder: MediaRecorder | null = null;
  const fps = stream.getVideoTracks()[0]?.getSettings().frameRate;
  return {
    record: (index) =>
      new Promise((resolve, reject) => {
        const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: plan.bitrate } : undefined);
        const writes: Promise<void>[] = [];
        let roll: ReturnType<typeof setTimeout>;
        let firstFrameAt: number | undefined;
        recorder = rec;
        rec.onstart = () => {
          firstFrameAt = Date.now();
          roll = setTimeout(() => rec.state === 'recording' && rec.stop(), plan.partSeconds * 1000);
        };
        rec.ondataavailable = (ev) => {
          if (ev.data.size === 0) return;
          const n = writes.length;
          // A failed write costs that second of video, never the rest of the part.
          writes.push(saveChunk(ownerId, index, n, ev.data).catch(() => onWriteError('This device is out of space for video.')));
        };
        rec.onerror = () => rec.state === 'recording' && rec.stop();
        rec.onstop = () => {
          clearTimeout(roll);
          const endedAt = Date.now();
          const durationSec = firstFrameAt ? (endedAt - firstFrameAt) / 1000 : undefined;
          Promise.all(writes).then(() => resolve(writes.length ? { uri: mimeType || 'video/webm', firstFrameAt, durationSec, ...(fps ? { fps: Math.round(fps) } : {}) } : null), reject);
        };
        rec.start(CHUNK_MS);
      }),
    stop: () => {
      if (recorder?.state === 'recording') recorder.stop();
    },
    store: (index, part) => finalizeSegment(ownerId, index, part.uri),
  };
}

/** The current camera picture, small and grey, for the framing check. */
function greyFrame(video: HTMLVideoElement | null): GreyImage | null {
  if (!video?.videoWidth) return null;
  const width = Math.min(FRAMING_WIDTH, video.videoWidth);
  const height = Math.round((width * video.videoHeight) / video.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  return { width, height, data };
}

const NO_CAMERA: PartRecorder = { record: async () => null, stop: () => undefined, store: async () => '' };

export function Recorder(props: RecorderProps) {
  const { ownerId, recordVideo, active, clockStartMs, onStrike, onLevel, onError, onNotice, onKnocked, checkFraming, style } = props;
  const t = useTheme();
  const videoEl = useRef<HTMLVideoElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<string | null>(navigator.mediaDevices ? null : 'This browser cannot record. Try Chrome, Edge or Safari.');
  const quality = useAppStore((s) => s.settings.captureQuality);
  // The browser picks the closest size and frame rate it has, so ask for what was chosen.
  const plan = useMemo(() => planCapture(quality, WEB_QUALITIES.map((q) => ({ ...QUALITY[q], maxFps: QUALITY[q].fps }))), [quality]);
  const phone = usePhoneState();
  const [attempt, setAttempt] = useState(0);
  const cbs = useRef({ onStrike, onLevel, onError });
  useEffect(() => {
    cbs.current = { onStrike, onLevel, onError };
  });

  // Open the camera / mic while the screen is active.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let opened: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({
        video: recordVideo ? { facingMode: { ideal: 'environment' }, width: { ideal: plan.width }, height: { ideal: plan.height }, frameRate: { ideal: plan.fps } } : false,
        // Raw audio: echo cancellation and noise suppression smear the sharp strike transients.
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        opened = s;
        // The browser can take the camera away (a call, another app, a cable pulled): reopen it.
        s.getTracks().forEach((tr) => {
          tr.onended = () => {
            if (!cancelled) setTimeout(() => !cancelled && setAttempt((n) => n + 1), REOPEN_MS);
          };
        });
        setStream(s);
        setProblem(null);
      })
      .catch((e: Error) => {
        const msg = e.name === 'NotAllowedError' ? 'Camera or microphone access was blocked. Allow it in your browser settings.' : e.message;
        setProblem(msg);
        cbs.current.onError?.(msg);
      });
    return () => {
      cancelled = true;
      opened?.getTracks().forEach((tr) => tr.stop());
      setStream(null);
    };
  }, [active, recordVideo, attempt, plan]);

  useEffect(() => {
    if (videoEl.current && stream) videoEl.current.srcObject = stream;
  }, [stream]);

  // Live strike detection.
  useEffect(() => {
    if (!stream) return;
    const handle = listenForStrikes(
      stream,
      (ms) => cbs.current.onStrike?.((ms - clockStartMs) / 1000),
      (lvl) => cbs.current.onLevel?.(lvl),
    );
    return () => handle.stop();
  }, [stream, clockStartMs]);

  const [writeError, setWriteError] = useState<string | null>(null);
  useEffect(() => {
    if (writeError) cbs.current.onError?.(writeError);
  }, [writeError]);
  const camera = useMemo(
    () => (stream && typeof MediaRecorder !== 'undefined' ? mediaRecorderCamera(stream, ownerId, plan, setWriteError) : null),
    [stream, ownerId, plan],
  );
  const checked = useRecordingLoop({ ...props, camera: camera ?? NO_CAMERA, hasRoom: hasRoomForVideo(phone), ready: recordVideo && camera !== null });

  // Tell other tabs this match is being recorded, so they leave its unfinished video alone.
  useEffect(() => {
    if (!recordVideo || !checked || !navigator.locks) return;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    navigator.locks.request(recordingLock(ownerId), () => held).catch(() => undefined);
    return () => release();
  }, [recordVideo, checked, ownerId]);

  const notice = useMemo(() => (recordVideo ? healthNotice(plan, phone) : null), [recordVideo, plan, phone]);
  const noticeKey = notice ? `${notice.level}:${notice.text}` : '';
  useEffect(() => {
    onNotice?.(notice);
    // Only when the words change, not on every battery reading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeKey]);

  const look = useCallback(async () => greyFrame(videoEl.current), []);
  const framing = useFraming({ enabled: Boolean(checkFraming) && active && stream !== null, mode: checkFraming ?? 'watch', look, canZoomOut: false });
  const { knocked } = framing;
  useEffect(() => {
    onKnocked?.(knocked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knocked]);

  if (!recordVideo) {
    return problem ? <Text style={[t.type.small, { color: t.color.danger }]}>{problem}</Text> : null;
  }

  return (
    <View style={[styles.box, { backgroundColor: '#000' }, style]}>
      {problem ? (
        <Text style={[t.type.body, { color: '#fff', textAlign: 'center', padding: 16 }]}>{problem}</Text>
      ) : (
        <video ref={videoEl} aria-label={active ? 'Recording in progress' : 'Camera preview'} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      )}
      {framing.show && !problem ? <FramingBadge state={framing} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', borderRadius: 18, alignItems: 'center', justifyContent: 'center', minHeight: 180 },
});
