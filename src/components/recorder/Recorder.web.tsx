/**
 * Browser recorder: MediaRecorder writes a chunk to IndexedDB every second and rolls
 * over to a new segment every two minutes. The same mic stream feeds the live
 * ball-strike listener that powers automatic point detection.
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SEGMENT_SECONDS } from '@/domain/video';
import { listenForStrikes } from '@/lib/video/liveAudio.web';
import { finalizeSegment, saveChunk } from '@/lib/video/videoStore.web';
import { useTheme } from '@/theme';
import { RecorderCapabilities, RecorderProps } from './types';

export const recorderCapabilities: RecorderCapabilities = { liveDetection: true, video: true };

const MIME_CANDIDATES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

const pickMime = (): string => {
  if (typeof MediaRecorder === 'undefined') return '';
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
};

export function Recorder({
  ownerId,
  recordVideo,
  active,
  clockStartMs,
  nextSegmentIndex,
  onSegment,
  onStrike,
  onLevel,
  onError,
  style,
}: RecorderProps) {
  const t = useTheme();
  const videoEl = useRef<HTMLVideoElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const indexRef = useRef(nextSegmentIndex);
  const cbs = useRef({ onSegment, onStrike, onLevel, onError });
  cbs.current = { onSegment, onStrike, onLevel, onError };

  // Open the camera / mic while the screen is active.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let opened: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({
        video: recordVideo ? { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
        // Raw audio: echo cancellation and noise suppression smear the sharp strike transients.
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        opened = s;
        setStream(s);
        setProblem(null);
      })
      .catch((e: Error) => {
        const msg = e.name === 'NotAllowedError' ? 'Camera or microphone access was blocked. Allow it in your browser settings.' : e.message;
        setProblem(msg);
        cbs.current.onError?.(msg);
      });
    if (!navigator.mediaDevices) setProblem('This browser cannot record. Try Chrome, Edge or Safari.');
    return () => {
      cancelled = true;
      opened?.getTracks().forEach((tr) => tr.stop());
      setStream(null);
    };
  }, [active, recordVideo]);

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

  // Segmented recording.
  useEffect(() => {
    if (!stream || !recordVideo) return;
    const mimeType = pickMime();
    if (typeof MediaRecorder === 'undefined') {
      setProblem('Recording is not supported in this browser.');
      return;
    }
    let stopped = false;
    let recorder: MediaRecorder | null = null;
    let rollTimer: ReturnType<typeof setTimeout> | null = null;

    const startSegment = (): void => {
      const index = indexRef.current++;
      const startedAt = Date.now();
      let n = 0;
      const writes: Promise<void>[] = [];
      recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 2_500_000 } : undefined);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) writes.push(saveChunk(ownerId, index, n++, ev.data));
      };
      recorder.onstop = async () => {
        try {
          await Promise.all(writes);
          const uri = await finalizeSegment(ownerId, index, mimeType || 'video/webm');
          cbs.current.onSegment({ index, uri, offset: (startedAt - clockStartMs) / 1000, duration: (Date.now() - startedAt) / 1000 });
        } catch (e) {
          cbs.current.onError?.(e instanceof Error ? e.message : 'Could not save video');
        }
        if (!stopped) startSegment();
      };
      recorder.start(1000);
      rollTimer = setTimeout(() => recorder?.state === 'recording' && recorder.stop(), SEGMENT_SECONDS * 1000);
    };

    startSegment();
    return () => {
      stopped = true;
      if (rollTimer) clearTimeout(rollTimer);
      if (recorder?.state === 'recording') recorder.stop();
    };
  }, [stream, recordVideo, ownerId, clockStartMs]);

  if (!recordVideo) {
    return problem ? <Text style={[t.type.small, { color: t.color.danger }]}>{problem}</Text> : null;
  }

  return (
    <View style={[styles.box, { backgroundColor: '#000' }, style]} accessible accessibilityLabel={active ? 'Recording in progress' : 'Camera preview'}>
      {problem ? (
        <Text style={[t.type.body, { color: '#fff', textAlign: 'center', padding: 16 }]}>{problem}</Text>
      ) : (
        <video ref={videoEl} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', borderRadius: 18, alignItems: 'center', justifyContent: 'center', minHeight: 180 },
});
