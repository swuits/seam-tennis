import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCourtSurface } from '@/components/court/useCourtSurface';
import { PointPrompt } from '@/components/match/PointPrompt';
import { ScoringPad } from '@/components/match/ScoringPad';
import { Recorder } from '@/components/recorder/Recorder';
import { Button } from '@/components/ui/Button';
import { HoldButton } from '@/components/ui/HoldButton';
import { PulseDot } from '@/components/ui/Motion';
import { Em } from '@/components/ui/Type';
import { liveScoreProps } from '@/domain/liveScore';
import { ballChangePoints, UMPIRE } from '@/domain/lore';
import { buzz } from '@/lib/feedback';
import { liveScore } from '@/lib/live/scoreActivity';
import { playSound } from '@/lib/sounds';
import { sheetIn, sheetOut } from '@/theme/motion';
import { CourtSurface } from '@/theme/tokens';
import { useLiveMatch } from '@/features/live/useLiveMatch';
import { useAppStore } from '@/store/useAppStore';
import { CourtTheme, useTheme } from '@/theme';

/** The whole screen is the court this match is played on. */
export default function LiveMatch() {
  const { id, record } = useLocalSearchParams<{ id: string; record?: string }>();
  const surface = useCourtSurface(useAppStore((s) => s.matches[id]));
  return (
    <CourtTheme surface={surface}>
      <StatusBar style="light" />
      <LiveCourt id={id} record={record} surface={surface} />
    </CourtTheme>
  );
}

function LiveCourt({ id, record, surface }: { id: string; record?: string; surface: CourtSurface }) {
  const t = useTheme();
  const [recordVideo] = useState(record !== '0');
  const [recording, setRecording] = useState(true);
  const [error, setError] = useState<string | null>(null);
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
      buzz('warning');
      // After the sound for the game that just ended.
      const timer = setTimeout(() => playSound('newBalls'), 1200);
      return () => clearTimeout(timer);
    }
  }, [newBalls, pointCount]);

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

  const finish = (): void => {
    setRecording(false);
    liveScore.end(liveScoreProps(match));
    useAppStore.getState().mutateMatch(match.id, (m) => ({ ...m, status: m.status === 'live' && !state.winner ? 'abandoned' : 'finished', updatedAt: new Date().toISOString() }));
    // Give the recorder a moment to flush the last segment.
    setTimeout(() => router.replace(`/match/${match.id}`), 600);
  };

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
      style={landscape ? { flex: 1 } : { height: Math.min(240, height * 0.24), minHeight: 0 }}
    />
  );

  const controls = (
    <View style={{ flex: 1 }}>
      <ScoringPad
        state={state}
        format={match.format}
        names={names}
        surface={surface}
        played={match.points.length}
        detailed={live.settings.detailedTagging}
        call={newBalls ? UMPIRE.newBalls : pointCount === 0 && recording ? UMPIRE.quiet : undefined}
        onPoint={(w, d) => live.scorePoint(w, d)}
        onUndo={live.undo}
        canUndo={match.points.length > 0}
      />
      {live.pending && !finished ? (
        <View style={styles.sheet}>
          <PointPrompt detected={live.pending} names={names} onWinner={(s) => live.scorePoint(s, {}, live.pending)} onDismiss={live.dismissPending} />
        </View>
      ) : finished ? (
        <Animated.View entering={sheetIn} exiting={sheetOut} style={[styles.sheet, styles.done, { backgroundColor: t.color.surface, borderColor: t.color.outline, borderWidth: t.isHighContrast ? 2 : 0 }]}>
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
          <Button label="See stats & replay" size="lg" variant="ball" onPress={finish} />
          <Button label="Undo last point" variant="ghost" onPress={live.undo} />
        </Animated.View>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.color.bg }}>
      <View style={styles.topBar}>
        <HoldButton label="Hold to end" a11yLabel="End match" testID="end-match" onConfirm={finish} style={styles.hold} />
        <View style={styles.status} accessible accessibilityLiveRegion="polite" accessibilityLabel={recording ? (live.inRally ? 'Recording, rally in progress' : 'Recording') : 'Paused'}>
          <PulseDot color={recording && !finished ? t.color.recording : t.color.textMuted} active={recording && !finished} />
          <Text style={[t.type.label, { color: t.color.text }]}>{recording && !finished ? (live.inRally ? 'Rally…' : recordVideo ? 'Rec' : 'Listening') : 'Paused'}</Text>
          {live.settings.autoDetectPoints && recording ? (
            <View style={[styles.level, { backgroundColor: t.color.surfaceAlt }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={{ width: `${Math.round(live.level * 100)}%`, height: '100%', backgroundColor: t.color.ball }} />
            </View>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={recording ? 'Pause recording' : 'Resume recording'}
          onPress={() => setRecording((r) => !r)}
          style={[styles.topBtn, { minHeight: t.minTouch }]}
        >
          <Text style={{ ...t.fonts.bodyBold, color: t.color.text }}>{recording ? 'Pause' : 'Resume'}</Text>
        </Pressable>
      </View>

      {error ? <Text style={[t.type.small, { color: t.color.danger, paddingHorizontal: 16 }]}>{error}</Text> : null}
      {voiceLabel ? <Text style={[t.type.small, { paddingHorizontal: 16 }]}>{voiceLabel}</Text> : null}
      {live.secondServe ? <Text style={[t.type.label, { color: t.color.danger, paddingHorizontal: 16 }]}>Second serve</Text> : null}

      <View style={[styles.body, landscape ? { flexDirection: 'row' } : null]}>
        {recordVideo ? <View style={landscape ? { flex: 1.3 } : null}>{camera}</View> : <View style={{ display: 'none' }}>{camera}</View>}
        <View style={{ flex: 1 }}>{controls}</View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 4 },
  topBtn: { paddingHorizontal: 14, justifyContent: 'center' },
  hold: { minHeight: 40, paddingHorizontal: 16 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  level: { width: 48, height: 6, borderRadius: 3, overflow: 'hidden' },
  body: { flex: 1, marginTop: 6 },
  sheet: { position: 'absolute', left: 14, right: 14, bottom: 14 },
  done: { borderRadius: 8, padding: 18, gap: 10 },
});
