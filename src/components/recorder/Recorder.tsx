/**
 * Native recorder: records back-to-back short segments with expo-camera so a crash,
 * phone call or dead battery never costs more than the current two minutes.
 */
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SEGMENT_SECONDS } from '@/domain/video';
import { saveSegment } from '@/lib/video/videoStore';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme';
import { RecorderCapabilities, RecorderProps } from './types';

export const recorderCapabilities: RecorderCapabilities = { liveDetection: false, video: true };

export function Recorder({ ownerId, recordVideo, active, clockStartMs, nextSegmentIndex, onSegment, onError, style }: RecorderProps) {
  useKeepAwake();
  const t = useTheme();
  const [cam, requestCam] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  const [ready, setReady] = useState(false);
  const ref = useRef<CameraView>(null);
  const activeRef = useRef(active);
  const indexRef = useRef(nextSegmentIndex);
  const loopRunning = useRef(false);
  activeRef.current = active;

  useEffect(() => {
    indexRef.current = Math.max(indexRef.current, nextSegmentIndex);
  }, [nextSegmentIndex]);

  useEffect(() => {
    if (!recordVideo || !ready || !active || loopRunning.current) return;
    loopRunning.current = true;
    (async () => {
      while (activeRef.current && ref.current) {
        const index = indexRef.current++;
        const startedAt = Date.now();
        try {
          const res = await ref.current.recordAsync({ maxDuration: SEGMENT_SECONDS, codec: 'avc1' });
          if (!res?.uri) break;
          const uri = await saveSegment(ownerId, index, res.uri);
          onSegment({ index, uri, offset: (startedAt - clockStartMs) / 1000, duration: (Date.now() - startedAt) / 1000 });
        } catch (e) {
          onError?.(e instanceof Error ? e.message : 'Recording failed');
          break;
        }
      }
      loopRunning.current = false;
    })();
  }, [recordVideo, ready, active, ownerId, clockStartMs, onSegment, onError]);

  useEffect(() => {
    if (!active) ref.current?.stopRecording();
  }, [active]);

  useEffect(() => () => ref.current?.stopRecording(), []);

  if (!recordVideo) return null;

  if (!cam?.granted || !mic?.granted) {
    return (
      <View style={[styles.box, { backgroundColor: t.color.surfaceAlt }, style]}>
        <Text style={[t.type.body, { color: t.color.text, textAlign: 'center', marginBottom: 12 }]}>
          Seam needs the camera and microphone to record your match.
        </Text>
        <Button
          label="Allow camera & microphone"
          onPress={async () => {
            await requestCam();
            await requestMic();
          }}
        />
      </View>
    );
  }

  return (
    <View style={[styles.box, style]} accessible accessibilityLabel={active ? 'Recording in progress' : 'Camera preview'}>
      <CameraView
        ref={ref}
        style={StyleSheet.absoluteFill}
        mode="video"
        facing="back"
        videoQuality="720p"
        videoBitrate={2_500_000}
        onCameraReady={() => setReady(true)}
        onMountError={(e) => onError?.(e.message)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', borderRadius: 18, alignItems: 'center', justifyContent: 'center', padding: 16, minHeight: 180 },
});
