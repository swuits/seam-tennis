/**
 * First run, in four short steps: hello, your name, where the phone goes, and one real point.
 * The ball that opened the app stays with you: it rolls along the baseline at the top as you go,
 * and that is the progress bar. Nothing asks for a permission here; that waits for a match.
 */
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useRef, useState } from 'react';
import { GestureResponderEvent, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LaunchTarget, useLaunch } from '@/components/brand/Launch';
import { SeamBall } from '@/components/brand/SeamBall';
import { CourtBackdrop } from '@/components/court/CourtBackdrop';
import { Scoreboard } from '@/components/match/Scoreboard';
import { ScoringPad } from '@/components/match/ScoringPad';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Controls';
import { Rise } from '@/components/ui/Motion';
import { Em, Headline } from '@/components/ui/Type';
import { restingTurn, TURN } from '@/domain/ballGeometry';
import { courtPlan } from '@/domain/courtPlan';
import { matchPoint, PRACTICE_FIRST_SERVER, PRACTICE_FORMAT } from '@/domain/onboarding';
import { initialState, replay } from '@/domain/scoring';
import { pointSound } from '@/domain/sounds';
import { scoreCall } from '@/domain/speech';
import { Point, Side } from '@/domain/types';
import { PlacementView } from '@/features/welcome/PlacementView';
import { announceScore, buzz } from '@/lib/feedback';
import { playSound } from '@/lib/sounds';
import { useAppStore } from '@/store/useAppStore';
import { useCourtSurface } from '@/components/court/useCourtSurface';
import { useTheme } from '@/theme';
import { Enter } from '@/components/ui/Enter';
import { arrivals, pageOut, springs } from '@/theme/motion';

const LAST = 3;
const SMALL = 26;
const GUTTER = 24;
const MAX_WIDTH = 480;
const BAR = 60;

/** New here: the club's hard court, until you pick or play on something else. */
export default function Welcome() {
  return (
    <>
      <StatusBar style="light" />
      <Steps />
    </>
  );
}

function Steps() {
  const t = useTheme();
  const surface = useCourtSurface();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { landed } = useLaunch();
  const still = useReducedMotion() || t.reduceMotion;
  const savedName = useAppStore((s) => s.settings.myName);
  const [step, setStep] = useState(0);
  const [forward, setForward] = useState(true);
  const [name, setName] = useState(savedName);

  const column = Math.min(width, MAX_WIDTH);
  const inner = column - GUTTER * 2;
  /** Small phones and landscape: the line moves up beside Back, and gaps shrink. */
  const tight = height < 700;
  const big = Math.min(216, Math.round(height * 0.27));
  const heroY = insets.top + (tight ? Math.max(20 + big / 2, height * 0.22) : Math.max(BAR + big / 2, height * 0.3));
  const trackY = insets.top + (tight ? 14 : BAR) + SMALL / 2;

  /** Room for the Back button when it shares a row with the line. */
  const lead = tight ? 40 : 0;

  const p = useSharedValue(0);
  const angle = useSharedValue(0);
  const hop = useSharedValue(0);

  const go = (next: number): void => {
    buzz('select');
    setForward(next > step);
    setStep(next);
    p.set(still ? next : withSpring(next, { ...springs.settle, duration: 520 }));
  };
  const finish = (then?: '/match/new'): void => {
    useAppStore.getState().setSettings({ onboarded: true, myName: name.trim() });
    // Back to the Home already underneath (a replay from Settings), or to a new one (first run).
    router.dismissTo('/');
    if (then) router.push(then);
  };
  const celebrate = (): void => {
    if (!still) hop.set(withSequence(withTiming(-34, { duration: 220 }), withSpring(0, { dampingRatio: 0.45, duration: 700 })));
  };

  // Ball: big in the middle on step 0, then a small one rolling along the line.
  const from = (width - column) / 2 + GUTTER + lead + SMALL / 2;
  const reach = inner - lead - SMALL;
  const shrink = SMALL / big;
  const ballStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(p.value, [0, 1, LAST], [width / 2, from + reach / LAST, from + reach]) - big / 2 },
      { translateY: interpolate(p.value, [0, 1, LAST], [heroY, trackY, trackY]) - big / 2 + hop.value },
      { scale: interpolate(p.value, [0, 1, LAST], [1, shrink, shrink]) },
      { rotate: `${p.value * 360}deg` },
    ],
  }));
  const trackStyle = useAnimatedStyle(() => ({ opacity: interpolate(p.value, [0.4, 1], [0, 1], 'clamp') }));
  const courtStyle = useAnimatedStyle(() => ({ opacity: interpolate(p.value, [0, 0.7], [1, 0], 'clamp') }));
  // The ball rests on the baseline; everything you read is on the clear run-off below it.
  const hello = useMemo(() => {
    const line = heroY + big * 0.46;
    return courtPlan(width, height, { top: line - height * 1.1, bottom: height - line, side: Math.max(28, (width - 620) / 2) });
  }, [width, height, heroY, big]);
  const doneStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.max(0, Math.min(1, p.value / LAST)) }] }));

  return (
    <View style={{ flex: 1, backgroundColor: t.color.bg }}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, courtStyle]}>
        <CourtBackdrop plan={hello} surface={surface} net={false} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.track, { top: trackY + SMALL / 2 - 2, width: inner - lead, left: (width - inner) / 2 + lead, backgroundColor: t.color.hairline }, trackStyle]}>
        <Animated.View style={[styles.done, { backgroundColor: t.color.text }, doneStyle]} />
      </Animated.View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Enter key={step} arrival={step === 0 && forward ? { spring: springs.settle } : arrivals.page(forward)} exiting={pageOut} style={{ flex: 1, paddingTop: step === 0 ? 0 : trackY + SMALL / 2 + 1 }}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.page, { width: column, paddingTop: step === 0 ? heroY + big / 2 + (tight ? 20 : 36) : tight ? 22 : 46, paddingBottom: insets.bottom + (tight ? 10 : 20) }]}
          >
            {step === 0 ? <Hello onNext={() => go(1)} onSkip={() => finish()} /> : null}
            {step === 1 ? <Name name={name} onName={setName} onNext={() => go(2)} /> : null}
            {step === 2 ? <Placement width={inner} onNext={() => go(3)} /> : null}
            {step === 3 ? <FirstPoint me={name.trim() || 'You'} onWin={celebrate} onMatch={() => finish('/match/new')} onHome={() => finish()} /> : null}
          </ScrollView>
        </Enter>
      </KeyboardAvoidingView>

      <View pointerEvents="none" style={{ position: 'absolute', left: width / 2 - big / 2, top: heroY - big / 2 }}>
        <LaunchTarget size={big}>{() => null}</LaunchTarget>
      </View>
      {landed ? (
        <Animated.View pointerEvents={step === 0 ? 'auto' : 'none'} style={[styles.ball, ballStyle]}>
          <Spinnable size={big} angle={angle} enabled={step === 0} />
        </Animated.View>
      ) : null}

      {step > 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => go(step - 1)} hitSlop={8} style={[styles.back, { top: tight ? trackY - 24 : insets.top + 8, left: (width - column) / 2 + 10 }]}>
          <Ionicons name="chevron-back" size={24} color={t.color.text} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Flick the ball and it spins on with your speed, then settles as the logo. */
function Spinnable({ size, angle, enabled }: { size: number; angle: ReturnType<typeof useSharedValue<number>>; enabled: boolean }) {
  const last = useRef({ x: 0, at: 0, v: 0 });
  const release = (): void => {
    const v = Date.now() - last.current.at > 80 ? 0 : last.current.v;
    if (Math.abs(v) > 2) buzz('select');
    angle.set(withSpring(restingTurn(angle.value, v), { dampingRatio: 1, duration: 900 + Math.min(900, Math.abs(v) * 40), velocity: v }));
  };
  return (
    <View
      testID="welcome-ball"
      onStartShouldSetResponder={() => enabled}
      onMoveShouldSetResponder={() => enabled}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e: GestureResponderEvent) => {
        last.current = { x: e.nativeEvent.pageX, at: Date.now(), v: 0 };
        angle.set(angle.value % TURN);
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const now = Date.now();
        const turned = (e.nativeEvent.pageX - last.current.x) / (size * 0.46);
        const v = turned / Math.max(0.008, (now - last.current.at) / 1000);
        angle.set(angle.value + turned);
        last.current = { x: e.nativeEvent.pageX, at: now, v: last.current.v * 0.4 + v * 0.6 };
      }}
      onResponderRelease={release}
      onResponderTerminate={release}
      style={Platform.OS === 'web' ? ({ touchAction: 'none', cursor: enabled ? 'grab' : 'auto' } as object) : undefined}
    >
      <SeamBall size={size} angle={angle} />
    </View>
  );
}

function Hello({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }) {
  const t = useTheme();
  return (
    <>
      <Rise index={0}>
        <Headline size={46} style={styles.centred}>
          Every point, <Em>kept.</Em>
        </Headline>
      </Rise>
      <Rise index={1.5}>
        <Text style={[t.type.body, styles.centred, { color: t.color.textMuted, fontSize: 18, lineHeight: 26, marginTop: 14 }]}>Film your match, keep the score, and watch it back without the waiting around.</Text>
      </Rise>
      <View style={styles.spacer} />
      <Rise index={3}>
        <Button testID="welcome-start" label="Let’s play" size="lg" onPress={onNext} />
        <Button testID="welcome-skip" label="Skip" variant="ghost" onPress={onSkip} style={{ marginTop: 6 }} />
      </Rise>
    </>
  );
}

function Name({ name, onName, onNext }: { name: string; onName: (v: string) => void; onNext: () => void }) {
  return (
    <>
      <Headline>
        What should the umpire <Em>call you?</Em>
      </Headline>
      <View style={{ marginTop: 28, marginBottom: 8 }}>
        <Field label="Your name" value={name} onChangeText={onName} placeholder="First name is fine" autoCapitalize="words" autoComplete="given-name" maxLength={24} returnKeyType="next" onSubmitEditing={onNext} testID="welcome-name" />
      </View>
      <Scoreboard state={initialState(PRACTICE_FORMAT, 'me')} format={PRACTICE_FORMAT} names={{ me: name.trim() || 'You', opp: 'Rival' }} />
      <View style={styles.spacer} />
      <Button testID="welcome-named" label="Continue" size="lg" onPress={onNext} />
    </>
  );
}

function Placement({ width, onNext }: { width: number; onNext: () => void }) {
  const t = useTheme();
  return (
    <>
      <Headline>
        {'Put the phone\n'}
        <Em>up high.</Em>
      </Headline>
      <Text style={[t.type.body, { color: t.color.textMuted, marginTop: 10, marginBottom: 22 }]}>Behind the baseline, sideways, with the whole court in view. Drag to raise it.</Text>
      <PlacementView width={width} />
      <View style={styles.spacer} />
      <Button testID="welcome-placed" label="Got it" size="lg" onPress={onNext} />
    </>
  );
}

function FirstPoint({ me, onWin, onMatch, onHome }: { me: string; onWin: () => void; onMatch: () => void; onHome: () => void }) {
  const t = useTheme();
  const surface = useCourtSurface();
  const [points, setPoints] = useState<Point[]>(matchPoint);
  const start = useMemo(() => matchPoint().length, []);
  const state = useMemo(() => replay(PRACTICE_FORMAT, PRACTICE_FIRST_SERVER, points).state, [points]);
  const names = { me, opp: 'Rival' };
  const over = Boolean(state.winner);

  const score = (winner: Side): void => {
    const next = [...points, { id: `practice-${points.length}`, winner }];
    const after = replay(PRACTICE_FORMAT, PRACTICE_FIRST_SERVER, next).state;
    setPoints(next);
    playSound(pointSound(after));
    announceScore(scoreCall(after, PRACTICE_FORMAT, names));
    buzz(after.winner ? 'set' : 'point');
    if (after.winner === 'me') onWin();
  };

  return (
    <>
      <Headline key={over ? 'over' : 'play'}>
        {state.winner === 'opp' ? (
          <>
            {'Next one\n'}
            <Em>is yours.</Em>
          </>
        ) : over ? (
          <>
            {'Game, set\n'}
            <Em>and match.</Em>
          </>
        ) : (
          <>
            {'Match point.\n'}
            <Em>Win it.</Em>
          </>
        )}
      </Headline>
      <Text style={[t.type.body, { color: t.color.textMuted, marginTop: 10, marginBottom: 22 }]}>
        {over ? 'That’s all there is to it. Seam does the counting; you play.' : 'Tap the side that won the point. On court you can also turn on voice and just say “my point”.'}
      </Text>
      <ScoringPad
        state={state}
        format={PRACTICE_FORMAT}
        names={names}
        surface={surface}
        played={points.length}
        detailed={false}
        onPoint={score}
        onUndo={() => setPoints(points.slice(0, -1))}
        canUndo={points.length > start}
        style={styles.court}
      />
      {over ? (
        <Rise index={2}>
          <Button testID="welcome-match" label="Start a match" size="lg" onPress={onMatch} />
          <Button testID="welcome-home" label="Look around first" variant="ghost" onPress={onHome} style={{ marginTop: 6 }} />
        </Rise>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  court: { minHeight: 380, marginHorizontal: -GUTTER, marginBottom: 14 },
  page: { flexGrow: 1, alignSelf: 'center', paddingHorizontal: GUTTER },
  centred: { textAlign: 'center' },
  spacer: { flex: 1, minHeight: 16 },
  ball: { position: 'absolute', left: 0, top: 0 },
  track: { position: 'absolute', height: 4, overflow: 'hidden' },
  done: { height: 4, transformOrigin: 'left' },
  back: { position: 'absolute', width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
