import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PointPrompt } from '@/components/match/PointPrompt';
import { Scoreboard } from '@/components/match/Scoreboard';
import { ScoringPad } from '@/components/match/ScoringPad';
import { BlackScreen } from '@/components/recorder/BlackScreen';
import { Recorder } from '@/components/recorder/Recorder';
import { Button } from '@/components/ui/Button';
import { HoldButton } from '@/components/ui/HoldButton';
import { PulseDot } from '@/components/ui/Motion';
import { Em } from '@/components/ui/Type';
import { LoopStatus } from '@/domain/capture/recordingLoop';
import { HealthNotice, shouldDim } from '@/domain/capture/health';
import { liveScoreProps } from '@/domain/liveScore';
import { scoreAfter } from '@/domain/detection/promptQueue';
import { ballChangePoints, UMPIRE } from '@/domain/lore';
import { currentServer } from '@/domain/scoring';
import { buzz, speak } from '@/lib/feedback';
import { liveScore } from '@/lib/live/scoreActivity';
import { flushRecording } from '@/lib/video/activeRecordings';
import { useScreenRest } from '@/lib/video/useScreenRest';
import { usePhoneState } from '@/lib/video/usePhoneState';
import { fadeIn, fadeOut } from '@/theme/motion';
import { useLiveMatch } from '@/features/live/useLiveMatch';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

export default function LiveMatch() {
  const t = useTheme();
  const { id, record } = useLocalSearchParams<{ id: string; record?: string }>();
  const [recordVideo] = useState(record !== '0');
  const [recording, setRecording] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [capture, setCapture] = useState<LoopStatus>('idle');
  const [ending, setEnding] = useState(false);
  const [notice, setNotice] = useState<HealthNotice | null>(null);
  const [knocked, setKnocked] = useState(false);
  const phone = usePhoneState();
  const live = useLiveMatch(id, recording);
  const { width, height } = useWindowDimensions();
  const landscape = width > height && width > 700;
  const m = live.match;
  const pointCount = m?.points.length ?? 0;
  const isOver = Boolean(live.result?.state.winner);

  // "New balls, please": after the 7th game, then every 9 (ITF), announced like the umpire.
  const ballCalls = useMemo(() => (m ? ballChangePoints(m.format, m.firstServer, m.points) : []), [m]);
  const newBalls = pointCount > 0 && ballCalls.includes(pointCount - 1) && !isOver;
  useEffect(() => {
    if (newBalls) {
      speak(UMPIRE.newBalls);
      buzz('warning');
    }
  }, [newBalls, pointCount]);

  // The screen may go black while filming, but never while something needs the player.
  const screen = useScreenRest({
    blackScreen: live.settings.blackScreen,
    needsRest: shouldDim(phone),
    capturing: recordVideo && recording && !isOver && !ending && capture === 'recording',
    needsPlayer: live.pending !== null || knocked || notice?.level === 'warning' || error !== null,
  });

  // Live score on the Lock Screen / Dynamic Island (iOS), kept in step with every point.
  const activityStarted = useRef(false);
  useEffect(() => {
    if (!m) return;
    const props = liveScoreProps(m);
    if (isOver) {
      liveScore.end(props);
      activityStarted.current = false;
    } else if (!activityStarted.current) {
      liveScore.start(props, m.id);
      activityStarted.current = true;
    } else {
      liveScore.update(props);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id, pointCount, isOver]);

  if (!live.match || !live.result) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.color.bg, padding: 20 }}>
        <Text style={t.type.title}>Match not found</Text>
        <Button label="Go home" onPress={() => router.replace('/')} />
      </SafeAreaView>
    );
  }

  const { match, result, names } = live;
  const state = result.state;
  const finished = Boolean(state.winner);

  const finish = async (): Promise<void> => {
    if (ending) return;
    setEnding(true);
    // Finish only once the last part is saved: auto-scoring starts as soon as a match is finished.
    // If the camera is stuck, recovery picks the part up later.
    await flushRecording(match.id);
    setRecording(false);
    liveScore.end(liveScoreProps(match));
    useAppStore.getState().mutateMatch(match.id, (m) => ({ ...m, status: m.status === 'live' && !state.winner ? 'abandoned' : 'finished', updatedAt: new Date().toISOString() }));
    router.replace(`/match/${match.id}`);
  };

  // Only say "Rec" while video is really being captured.
  const on = recording && !finished;
  const capturing = on && !ending && (!recordVideo || capture === 'recording');
  const statusText = ending ? 'Saving…' : !on ? 'Paused' : !capturing ? (capture === 'idle' ? 'Starting…' : 'Reconnecting camera…') : live.inRally ? 'Rally…' : recordVideo ? 'Rec' : 'Listening';

  const voiceLabel = {
    off: null,
    starting: 'Starting voice…',
    listening: `🎙 Listening${live.voice.lastHeard ? ` · heard “${live.voice.lastHeard}”` : ''}`,
    unavailable: 'Voice scoring is not available on this device',
    denied: 'Microphone permission needed for voice scoring',
    error: 'Voice scoring paused',
  }[live.voice.status];

  const camera = (
    <Recorder
      ownerId={match.id}
      recordVideo={recordVideo}
      active={recording && !finished}
      clockStartMs={live.clockStartMs}
      nextSegmentIndex={match.video.length ? Math.max(...match.video.map((v) => v.index)) + 1 : 0}
      onSegment={live.onSegment}
      onStrike={live.onStrike}
      onLevel={live.setLevel}
      onError={setError}
      onNotice={setNotice}
      onKnocked={setKnocked}
      checkFraming={pointCount === 0 ? 'setup' : 'watch'}
      onStatus={(s) => {
        setCapture(s);
        if (s === 'recording') setError(null);
      }}
      style={landscape ? { flex: 1 } : { height: Math.min(260, height * 0.3), minHeight: 110, flexShrink: 1 }}
    />
  );

  const controls = (
    <View style={{ gap: 12 }}>
      <Scoreboard state={state} format={match.format} names={names} />
      {live.pending && !finished ? (
        <PointPrompt
          key={live.pending.startT}
          detected={live.pending}
          waiting={live.waitingCount}
          secondsAgo={Math.max(0, live.now() - live.pending.endT)}
          names={names}
          after={{ me: scoreAfter(state, match.format, 'me'), opp: scoreAfter(state, match.format, 'opp') }}
          onWinner={(s) => live.scorePoint(s)}
          onDismiss={() => live.dismissPending()}
        />
      ) : finished ? (
        <View style={{ gap: 10 }}>
          <Text style={t.type.label}>Game, set and match</Text>
          <Text accessibilityRole="header" style={t.type.title}>
            {state.winner === 'me' ? (
              <>
                {names.me}, <Em>well played.</Em>
              </>
            ) : (
              <>
                {names.opp} <Em>takes it.</Em>
              </>
            )}
          </Text>
          <Button label="See stats & replay" size="lg" onPress={finish} />
          <Button label="Undo last point" variant="secondary" onPress={live.undo} />
        </View>
      ) : (
        <ScoringPad
          names={names}
          server={currentServer(state)}
          detailed={live.settings.detailedTagging}
          onPoint={(w, d) => live.scorePoint(w, d)}
          onUndo={live.undo}
          canUndo={match.points.length > 0}
        />
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.color.bg }}>
    <Stack.Screen options={{ autoHideHomeIndicator: screen.black }} />
    <SafeAreaView style={{ flex: 1 }} onTouchStart={screen.wake}>
      <View style={styles.topBar}>
        <HoldButton label="Hold to end" a11yLabel="End match" testID="end-match" onConfirm={finish} style={styles.hold} />
        <View style={styles.status} accessible accessibilityLiveRegion="polite" accessibilityLabel={capturing ? (live.inRally ? 'Recording, rally in progress' : 'Recording') : statusText}>
          <PulseDot color={capturing ? t.color.recording : t.color.textMuted} active={capturing} />
          <Text style={[t.type.label, { color: t.color.text }]}>{statusText}</Text>
          {live.settings.autoDetectPoints && recording ? (
            <View style={[styles.level, { backgroundColor: t.color.surfaceAlt }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={{ width: `${Math.round(live.level * 100)}%`, height: '100%', backgroundColor: t.color.ball }} />
            </View>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={recording ? 'Pause recording' : 'Resume recording'}
          disabled={ending}
          onPress={() => setRecording((r) => !r)}
          style={[styles.topBtn, { minHeight: t.minTouch }]}
        >
          <Text style={{ ...t.fonts.bodyBold, color: t.color.text }}>{recording ? 'Pause' : 'Resume'}</Text>
        </Pressable>
      </View>

      {error ? <Text style={[t.type.small, { color: t.color.danger, paddingHorizontal: 16 }]}>{error}</Text> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={[t.type.small, { color: notice.level === 'warning' ? t.color.danger : t.color.textMuted, paddingHorizontal: 16 }]}>
          {notice.text}
        </Text>
      ) : null}
      {voiceLabel ? <Text style={[t.type.small, { paddingHorizontal: 16 }]}>{voiceLabel}</Text> : null}
      {live.secondServe ? <Text style={[t.type.label, { color: t.color.danger, paddingHorizontal: 16 }]}>Second serve</Text> : null}
      {newBalls || (pointCount === 0 && recording && !finished && !live.pending) ? (
        <Animated.View entering={fadeIn} exiting={fadeOut} style={[styles.call, { borderColor: t.color.hairline, backgroundColor: t.color.surface }]} accessible accessibilityLiveRegion="polite">
          <View style={[styles.callBall, { backgroundColor: t.color.ball }]} />
          <Text style={{ ...t.fonts.quote, fontSize: 18, color: t.color.text }}>{newBalls ? UMPIRE.newBalls : UMPIRE.quiet}</Text>
        </Animated.View>
      ) : null}

      <View style={[styles.body, landscape ? { flexDirection: 'row' } : null]}>
        {recordVideo ? (
          <View style={landscape ? { flex: 1.3 } : { flexShrink: 1 }}>
            {camera}
            {capturing ? (
              <Pressable
                testID="go-black"
                accessibilityRole="button"
                accessibilityLabel="Turn the screen black and keep recording"
                onPress={screen.goBlack}
                style={[styles.black, { minHeight: t.minTouch }]}
              >
                <Text style={{ ...t.fonts.bodyBold, fontSize: 13, color: '#FFFFFF' }}>Black screen</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={{ display: 'none' }}>{camera}</View>
        )}
        <View style={landscape ? { flex: 1 } : { flexGrow: 1, justifyContent: 'flex-end' }}>{controls}</View>
      </View>
    </SafeAreaView>
    {screen.black ? <BlackScreen onWake={screen.wake} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 4 },
  topBtn: { paddingHorizontal: 14, justifyContent: 'center' },
  // Over live video, like the lens button in the other corner, so fixed colours.
  black: { position: 'absolute', top: 8, left: 8, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  hold: { minHeight: 40, paddingHorizontal: 16 },
  call: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, marginTop: 6 },
  callBall: { width: 10, height: 10, borderRadius: 5 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  level: { width: 48, height: 6, borderRadius: 3, overflow: 'hidden' },
  body: { flex: 1, padding: 16, gap: 16 },
});
