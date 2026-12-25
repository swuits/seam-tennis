/**
 * Scoring is the court itself: tap the half of the player who won the point. You are always the
 * near side. The score stands on the court, the net says what the next point means, and with
 * detailed tagging on, a strip underneath adds how the point was served and how it ended.
 */
import { useState } from 'react';
import { LayoutChangeEvent, Pressable, ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { BigNumber } from '@/components/court/BigNumber';
import { CourtBackdrop } from '@/components/court/CourtBackdrop';
import { RallyBall } from '@/components/court/RallyBall';
import { FlipTile } from '@/components/ui/Motion';
import { CourtPlan, courtPlan } from '@/domain/courtPlan';
import { currentServer, gameDisplay, ScoreState } from '@/domain/scoring';
import { pointStatus, scoreSummary, setScores } from '@/domain/scoreText';
import { MatchFormat, PointOutcome, ServeResult, Side } from '@/domain/types';
import { useTheme } from '@/theme';
import { fadeIn } from '@/theme/motion';
import { CourtSurface, courtPaint } from '@/theme/tokens';

export interface PointDetails {
  serve?: ServeResult;
  outcome?: PointOutcome;
}

interface Props {
  state: ScoreState;
  format: MatchFormat;
  names: { me: string; opp: string };
  surface: CourtSurface;
  /** Points played so far: a new one sends the ball across. */
  played: number;
  detailed: boolean;
  /** Said on the net instead of the score's own line ("New balls, please."). */
  call?: string;
  onPoint: (winner: Side, details: PointDetails) => void;
  onUndo: () => void;
  canUndo: boolean;
  style?: StyleProp<ViewStyle>;
}

const OUTCOMES: { value: PointOutcome; label: string }[] = [
  { value: 'ace', label: 'Ace' },
  { value: 'winner', label: 'Winner' },
  { value: 'forcedError', label: 'Forced error' },
  { value: 'unforcedError', label: 'Unforced error' },
  { value: 'doubleFault', label: 'Double fault' },
];

/** Room outside each baseline, where the server stands with the ball. */
const RUN_OFF = 46;
const NAME_ROW = 34;
/** Height of the plate on the net. */
const PLATE = 36;

export function ScoringPad({ state, format, names, surface, played, detailed, call, onPoint, onUndo, canUndo, style }: Props) {
  const t = useTheme();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [serve, setServe] = useState<ServeResult>('first');
  const [outcome, setOutcome] = useState<PointOutcome | undefined>();
  const over = Boolean(state.winner);
  const plan = courtPlan(box.width, box.height, { top: RUN_OFF, bottom: RUN_OFF, side: Math.max(16, box.width * 0.077) });

  const commit = (winner: Side): void => {
    onPoint(winner, detailed ? { serve: outcome === 'doubleFault' ? 'double' : serve, outcome } : {});
    setServe('first');
    setOutcome(undefined);
  };

  const half = (side: Side) => (
    <Pressable
      key={side}
      testID={side === 'me' ? 'point-me' : 'point-opp'}
      accessibilityRole="button"
      accessibilityLabel={`Point to ${names[side]}`}
      accessibilityHint={currentServer(state) === side ? 'Serving' : undefined}
      disabled={over}
      onPress={() => commit(side)}
      style={({ pressed }) => [styles.half, side === 'me' ? { top: plan.net, bottom: 0 } : { top: 0, height: plan.net }, { backgroundColor: pressed ? 'rgba(255,255,255,0.16)' : 'transparent' }]}
    />
  );

  return (
    <View style={[styles.fill, style]}>
      <View
        style={styles.fill}
        onLayout={(e: LayoutChangeEvent) => {
          const { width, height } = e.nativeEvent.layout;
          setBox({ width, height });
        }}
      >
        {box.width > 0 && box.height > 0 ? (
          <>
            <CourtBackdrop plan={plan} surface={surface} />
            {half('opp')}
            {half('me')}
            <CourtScore plan={plan} state={state} format={format} names={names} surface={surface} call={call} />
            <RallyBall plan={plan} server={currentServer(state)} inGame={state.game.me + state.game.opp} played={played} lastWinner={state.lastEventWinner} gap={24} />
          </>
        ) : null}
      </View>
      {over ? null : (
        <View style={styles.under}>
          {detailed ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.tags}>
              <View accessibilityRole="radiogroup" accessibilityLabel="Serve" style={styles.group}>
                <Tag label="1st serve" on={serve === 'first'} onPress={() => setServe('first')} />
                <Tag label="2nd serve" on={serve === 'second'} onPress={() => setServe('second')} />
              </View>
              <View accessibilityRole="radiogroup" accessibilityLabel="How the point ended" style={styles.group}>
                {OUTCOMES.map((o) => (
                  <Tag key={o.value} label={o.label} on={outcome === o.value} onPress={() => setOutcome(outcome === o.value ? undefined : o.value)} />
                ))}
              </View>
            </ScrollView>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Undo last point" accessibilityState={{ disabled: !canUndo }} disabled={!canUndo} onPress={onUndo} style={({ pressed }) => [styles.undo, { minHeight: t.minTouch, opacity: !canUndo ? 0.5 : pressed ? 0.7 : 1 }]}>
            <Text style={{ ...t.fonts.bodyBold, fontSize: 16, color: t.color.text }}>Undo last point</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

/** Names, sets and the two big numbers, painted on the court. Taps fall through to the halves. */
function CourtScore({ plan, state, format, names, surface, call }: { plan: CourtPlan; state: ScoreState; format: MatchFormat; names: Props['names']; surface: CourtSurface; call?: string }) {
  const t = useTheme();
  const paint = courtPaint(surface, t.mode);
  const game = gameDisplay(state, format);
  const status = call ?? pointStatus(state, format, names);
  const inner = plan.right - plan.left;
  // Each number stands midway between the net's plate and that player's name.
  const room = plan.court.height / 2 - PLATE / 2 - NAME_ROW - 8;
  const numberHeight = Math.max(36, Math.min(room - 14, inner * 0.62));
  const row = (side: Side) => {
    const sets = setScores(state, side);
    return (
      <View key={side} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.names, { left: plan.left + 12, width: inner - 24, height: NAME_ROW }, side === 'me' ? { top: plan.court.y + plan.court.height - NAME_ROW - 8 } : { top: plan.court.y + 8 }]}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ ...t.fonts.display, flexShrink: 1, fontSize: 25, color: paint.line }}>
          {names[side]}
        </Text>
        <View style={styles.sets}>
          {sets.map((v, i) => {
            const done = Boolean(state.winner) || i < sets.length - 1;
            const face = { ...t.fonts.display, fontSize: 22, textAlign: 'center' as const, color: paint.line, opacity: done ? 0.8 : 1 };
            return t.isHighContrast || t.reduceMotion ? (
              <Text key={i} maxFontSizeMultiplier={1.2} style={[face, { minWidth: 26, opacity: 1 }]}>
                {v}
              </Text>
            ) : (
              <FlipTile key={i} value={String(v)} height={30} background={done ? paint.out : paint.deep} minWidth={26} padding={4} radius={3} textStyle={face} />
            );
          })}
        </View>
      </View>
    );
  };
  const number = (side: Side) => {
    const centre = plan.net + (side === 'me' ? 1 : -1) * (PLATE / 2 + room / 2);
    return (
      <View key={side} style={{ position: 'absolute', left: plan.left, top: centre - numberHeight / 2 }}>
        <BigNumber value={state.winner ? String(state.setsWon[side]) : game[side]} width={inner} height={numberHeight} color={paint.line} outline={paint.in} from={side === 'me' ? 'below' : 'above'} />
      </View>
    );
  };
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {number('opp')}
      {number('me')}
      {row('opp')}
      {row('me')}
      {/* The whole score is spoken from the net, so a screen reader's touch still reaches both halves. */}
      <View accessible accessibilityRole="summary" testID="scoreboard" accessibilityLabel={scoreSummary(state, format, names)} accessibilityLiveRegion="polite" style={[styles.plateRow, { top: plan.net - PLATE / 2 }]}>
        <View style={[styles.plate, { borderColor: paint.line, borderWidth: t.isHighContrast ? 1.5 : 0 }]}>
          <Animated.Text key={status} entering={fadeIn} numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ ...t.fonts.bodyBold, fontSize: 17, color: '#FFFFFF' }}>
            {status}
          </Animated.Text>
        </View>
      </View>
    </View>
  );
}

function Tag({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      aria-checked={on}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.tag, { minHeight: Math.max(44, t.minTouch - 4), borderColor: t.color.outline, backgroundColor: on ? t.color.selected : 'transparent' }]}
    >
      <Text style={{ ...t.fonts.bodyBold, fontSize: 15, color: on ? t.color.onSelected : t.color.text }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  half: { position: 'absolute', left: 0, right: 0 },
  names: { position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sets: { flexDirection: 'row', gap: 5 },
  plateRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  plate: { backgroundColor: '#101820', borderRadius: 5, paddingHorizontal: 16, height: PLATE, justifyContent: 'center', maxWidth: '86%' },
  under: { paddingTop: 2 },
  tags: { gap: 14, paddingHorizontal: 16, flexGrow: 1, justifyContent: 'center' },
  group: { flexDirection: 'row', gap: 6 },
  tag: { borderWidth: 2, borderRadius: 4, paddingHorizontal: 12, justifyContent: 'center' },
  undo: { alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
