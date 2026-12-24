/**
 * Native recorder: back-to-back short parts with expo-camera, so a crash, a phone call or a dead
 * battery never costs more than the last few seconds. The rules live in `RecordingLoop`.
 */
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SEGMENT_SECONDS } from '@/domain/video';
import { saveSegment } from '@/lib/video/videoStore';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme';
import { RecorderCapabilities, RecorderProps } from './types';
import { PartRecorder, useRecordingLoop } from './useRecordingLoop';

export const recorderCapabilities: RecorderCapabilities = { liveDetection: false, video: true };

export function Recorder(props: RecorderProps) {
  const { ownerId, recordVideo, active, onError, style } = props;
  useKeepAwake();
  const t = useTheme();
  const [cam, requestCam] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  const [ready, setReady] = useState(false);
  const view = useRef<CameraView>(null);
  const firstFrameAt = useRef<number | undefined>(undefined);

  const camera = useMemo<PartRecorder>(
    () => ({
      record: async () => {
        firstFrameAt.current = undefined;
        const res = await view.current?.recordAsync({ maxDuration: SEGMENT_SECONDS, codec: 'avc1' });
        return res?.uri ? { uri: res.uri, firstFrameAt: firstFrameAt.current } : null;
      },
      stop: () => view.current?.stopRecording(),
      store: (index, part) => saveSegment(ownerId, index, part.uri),
    }),
    [ownerId],
  );
  useRecordingLoop({ ...props, camera, ready: recordVideo && ready });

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
        ref={view}
        style={StyleSheet.absoluteFill}
        mode="video"
        facing="back"
        videoQuality="720p"
        videoBitrate={2_500_000}
        onCameraReady={() => setReady(true)}
        onMountError={(e) => onError?.(e.message)}
        onRecordingProgress={(e) => {
          // The camera takes a moment to start; this pins the video to the match clock exactly.
          firstFrameAt.current ??= Date.now() - e.duration * 1000;
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', borderRadius: 18, alignItems: 'center', justifyContent: 'center', padding: 16, minHeight: 180 },
});
