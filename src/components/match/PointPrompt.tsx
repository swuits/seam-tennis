import { useEffect } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { PressableScale } from '@/components/ui/PressableScale';
import { sheetIn, sheetOut } from '@/theme/motion';
import { Question } from '@/domain/detection/promptQueue';
import { Side } from '@/domain/types';
import { useTheme } from '@/theme';

interface Props {
  detected: Question;
  /** Questions waiting, this one included. */
  waiting: number;
  /** How long ago the rally ended, when this appeared. */
  secondsAgo: number;
  /** The score if each side won it. */
  after: { me: string; opp: string };
  names: { me: string; opp: string };
  onWinner: (side: Side) => void;
  onDismiss: () => void;
}

const LATE_SECONDS = 15;
const ago = (seconds: number): string => (seconds < 60 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`);

/**
 * Shown when the point detector hears the rally end. Big two-choice prompt, announced
 * to screen readers and answerable by voice ("my point" / "their point" / "not a point").
 * Each answer shows the score it leads to, so a wrong tap is easy to spot.
 */
export function PointPrompt({ detected, waiting, secondsAgo, after, names, onWinner, onDismiss }: Props) {
  const t = useTheme();
  const rally = `${detected.rallyEstimate}-shot rally`;
  // A late question needs context: which point was this?
  const late = secondsAgo > LATE_SECONDS ? ` · ${ago(secondsAgo)} ago` : '';

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`Point over. ${detected.rallyEstimate} shot rally. Who won?`);
  }, [detected]);

  const choice = (side: Side) => (
    <PressableScale
      pressScale={0.94}
      accessibilityRole="button"
      accessibilityLabel={`${side === 'me' ? names.me : names.opp} won the point. ${after[side]}`}
      testID={`prompt-${side}`}
      onPress={() => onWinner(side)}
      style={[styles.choice, { backgroundColor: side === 'me' ? t.color.me : t.color.opp, minHeight: 72 * t.touchScale }]}
    >
      <Text style={{ ...t.fonts.display, fontSize: 20, color: side === 'me' ? t.color.onMe : t.color.onOpp }}>
        {side === 'me' ? 'Me' : names.opp}
      </Text>
      <Text style={{ ...t.fonts.bodyBold, fontSize: 14, fontVariant: ['tabular-nums'], color: side === 'me' ? t.color.onMe : t.color.onOpp }}>{after[side]}</Text>
    </PressableScale>
  );

  return (
    <Animated.View
      entering={sheetIn}
      exiting={sheetOut}
      accessibilityViewIsModal
      accessibilityLiveRegion="assertive"
      style={[styles.sheet, { backgroundColor: t.color.surface, borderColor: t.color.ball }]}
    >
      <Text style={t.type.label}>{waiting > 1 ? `1 of ${waiting} points to call` : 'Point over'} · {rally}{detected.hadFault || detected.secondServe ? ' · 2nd serve' : ''}{late}</Text>
      <Text style={[t.type.title, { marginVertical: 8 }]}>Who won it?</Text>
      <View style={styles.row}>
        {choice('me')}
        {choice('opp')}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Not a point, dismiss" onPress={onDismiss} style={[styles.dismiss, { minHeight: t.minTouch }]}>
        <Text style={{ ...t.fonts.bodyMedium, color: t.color.textMuted }}>Not a point</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: { borderRadius: 24, borderWidth: 3, padding: 18 },
  row: { flexDirection: 'row', gap: 12 },
  choice: { flex: 1, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dismiss: { alignItems: 'center', justifyContent: 'center', marginTop: 4 },
});
