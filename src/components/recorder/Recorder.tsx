/**
 * Native recorder: back-to-back short parts with expo-camera, so a crash, a phone call or a dead
 * battery never costs more than the last few seconds. The rules live in `RecordingLoop`; frame
 * rate and exposure come from the local `seam-capture` module.
 */
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { hasRoomForVideo, healthNotice } from '@/domain/capture/health';
import { availableQualities, CaptureQuality, MAX_PART_BYTES, PhoneState, planCapture, QUALITY } from '@/domain/capture/quality';
import { cameraFormats, canReadPictures, greyPicture, Interruption, onInterruption, setFormat, startExposureControl, ULTRA_WIDE_LENS, WIDE_LENS } from '@/lib/video/cameraControl';
import { usePhoneState } from '@/lib/video/usePhoneState';
import { saveSegment } from '@/lib/video/videoStore';
import { Button } from '@/components/ui/Button';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { FramingBadge } from './FramingBadge';
import { RecorderCapabilities, RecorderProps } from './types';
import { useFraming } from './useFraming';
import { PartRecorder, useRecordingLoop } from './useRecordingLoop';

export const recorderCapabilities: RecorderCapabilities = { liveDetection: false, video: true, qualities: () => availableQualities(cameraFormats(WIDE_LENS)) };

/** After changing lens or bitrate, the camera needs a moment before it can record. */
const LENS_SETTLE_MS = 700;
const PROP_SETTLE_MS = 60;
/** A format that failed this often in a row is given up on for the plainest one. */
const FAILURES_BEFORE_PLAIN = 2;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function Recorder(props: RecorderProps) {
  const { ownerId, recordVideo, active, onError, onNotice, onKnocked, checkFraming, style } = props;
  useKeepAwake();
  const t = useTheme();
  const chosen = useAppStore((s) => s.settings.captureQuality);
  const phone = usePhoneState();
  const [cam, requestCam] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  const [ready, setReady] = useState(false);
  const [lens, setLens] = useState(WIDE_LENS);
  const [bitrate, setBitrate] = useState(QUALITY.saver.bitrate);
  const [interruption, setInterruption] = useState<Interruption>('none');
  const view = useRef<CameraView>(null);
  const firstFrameAt = useRef<number | undefined>(undefined);
  const failures = useRef(0);
  const fps = useRef(QUALITY.saver.fps);
  const wanted = useRef<{ lens: string; quality: CaptureQuality; phone: PhoneState }>({ lens, quality: chosen, phone });
  const usedLens = useRef(lens);
  const hasUltraWide = useMemo(() => cameraFormats(ULTRA_WIDE_LENS) !== null, []);

  useEffect(() => {
    wanted.current = { ...wanted.current, quality: chosen, phone };
  }, [chosen, phone]);

  const camera = useMemo<PartRecorder>(
    () => ({
      record: async () => {
        // Between parts is the only safe time to change lens or format.
        const { lens: nextLens, quality, phone: state } = wanted.current;
        if (nextLens !== usedLens.current) {
          usedLens.current = nextLens;
          setLens(nextLens);
          await sleep(LENS_SETTLE_MS);
        }
        const plain = failures.current >= FAILURES_BEFORE_PLAIN;
        const formats = cameraFormats(nextLens);
        // Set the plain format too: otherwise the camera would stay in the one that keeps failing.
        const plan = planCapture(plain ? 'saver' : quality, formats, state);
        const formatSet = formats !== null && (await setFormat(nextLens, plan));
        const used = formatSet ? plan : planCapture('saver', null, state);
        fps.current = used.fps;
        setBitrate(used.bitrate);
        await sleep(PROP_SETTLE_MS);

        firstFrameAt.current = undefined;
        failures.current += 1;
        const res = await view.current?.recordAsync({ maxDuration: used.partSeconds, maxFileSize: MAX_PART_BYTES, codec: 'avc1' });
        if (!res?.uri) return null;
        failures.current = 0;
        return { uri: res.uri, firstFrameAt: firstFrameAt.current, ...(formatSet ? { fps: used.fps } : {}) };
      },
      stop: () => view.current?.stopRecording(),
      store: (index, part) => saveSegment(ownerId, index, part.uri),
    }),
    [ownerId],
  );
  useRecordingLoop({ ...props, camera, hasRoom: hasRoomForVideo(phone), ready: recordVideo && ready });

  // Layout effects are cleaned up while the camera view still exists; later, a stop goes nowhere.
  useLayoutEffect(() => {
    const ref = view;
    return () => {
      ref.current?.stopRecording();
    };
  }, []);

  useEffect(() => (recordVideo && ready ? startExposureControl(lens, () => fps.current) : undefined), [recordVideo, ready, lens]);
  useEffect(() => onInterruption((on, reason) => setInterruption(on ? reason : 'none')), []);

  // Battery, heat and storage news for the screen to show.
  const notice = useMemo(() => {
    if (!recordVideo) return null;
    if (interruption === 'heat') return { level: 'warning' as const, text: 'Your phone is too hot to film. Recording restarts by itself when it cools down.' };
    return healthNotice(planCapture(chosen, cameraFormats(lens), phone), phone);
  }, [recordVideo, interruption, chosen, lens, phone]);
  const noticeKey = notice ? `${notice.level}:${notice.text}` : '';
  useEffect(() => {
    onNotice?.(notice);
    // Only when the words change, not on every battery reading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeKey]);

  const look = useCallback(async () => {
    const photo = await view.current?.takePictureAsync({ shutterSound: false, quality: 0.5 });
    return photo ? greyPicture(photo.uri) : null;
  }, []);
  const zoomedOut = lens === ULTRA_WIDE_LENS;
  const framing = useFraming({ enabled: Boolean(checkFraming) && active && ready, mode: checkFraming ?? 'watch', look: canReadPictures ? look : null, canZoomOut: hasUltraWide && !zoomedOut });
  const { knocked } = framing;
  useEffect(() => {
    onKnocked?.(knocked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knocked]);

  const switchLens = (): void => {
    wanted.current = { ...wanted.current, lens: zoomedOut ? WIDE_LENS : ULTRA_WIDE_LENS };
    // Ends the current part cleanly; the next one starts with the new lens.
    view.current?.stopRecording();
  };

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
    <View style={[styles.box, style]}>
      <View style={StyleSheet.absoluteFill} accessible accessibilityLabel={active ? 'Recording in progress' : 'Camera preview'}>
        <CameraView
          ref={view}
          style={StyleSheet.absoluteFill}
          mode="video"
          facing="back"
          selectedLens={lens}
          // The size before seam-capture sets the exact format. Never change it while mounted: that would undo the format.
          videoQuality="720p"
          videoBitrate={bitrate}
          animateShutter={false}
          onCameraReady={() => setReady(true)}
          onMountError={(e) => onError?.(e.message)}
          onRecordingProgress={(e) => {
            // The camera takes a moment to start; this pins the video to the match clock exactly.
            firstFrameAt.current ??= Date.now() - e.duration * 1000;
          }}
        />
      </View>
      {hasUltraWide && active ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={zoomedOut ? 'Use the normal lens' : 'Use the wide lens to fit more of the court'}
          onPress={switchLens}
          style={[styles.lens, { minHeight: t.minTouch, minWidth: t.minTouch }]}
        >
          <Text style={[t.fonts.bodyBold, styles.lensText]}>{zoomedOut ? '0.5×' : '1×'}</Text>
        </Pressable>
      ) : null}
      {framing.show ? <FramingBadge state={framing} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', borderRadius: 18, alignItems: 'center', justifyContent: 'center', padding: 16, minHeight: 180 },
  lens: { position: 'absolute', top: 8, right: 8, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  lensText: { color: '#FFFFFF', fontSize: 14 },
});
