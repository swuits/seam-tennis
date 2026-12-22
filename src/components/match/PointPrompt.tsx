import { useEffect } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { PressableScale } from '@/components/ui/PressableScale';
import { sheetIn, sheetOut } from '@/theme/motion';
import { DetectedPoint } from '@/domain/detection/points';
import { Side } from '@/domain/types';
import { useTheme } from '@/theme';

interface Props {
  detected: DetectedPoint;
  names: { me: string; opp: string };
  onWinner: (side: Side) => void;
  onDismiss: () => void;
}

/**
 * Shown when the point detector hears the rally end. Big two-choice prompt, announced
 * to screen readers and answerable by voice ("my point" / "their point").
 */
export function PointPrompt({ detected, names, onWinner, onDismiss }: Props) {
  const t = useTheme();

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`Point over. ${detected.rallyEstimate} shot rally. Who won?`);
  }, [detected]);

  const choice = (side: Side) => (
    <PressableScale
      pressScale={0.94}
      accessibilityRole="button"
      accessibilityLabel={`${side === 'me' ? names.me : names.opp} won the point`}
      onPress={() => onWinner(side)}
      style={[styles.choice, { backgroundColor: side === 'me' ? t.color.me : t.color.opp, minHeight: 72 * t.touchScale }]}
    >
      <Text style={{ fontFamily: t.fonts.display, fontSize: 20, color: side === 'me' ? t.color.onMe : t.color.onOpp }}>
        {side === 'me' ? 'Me' : names.opp}
      </Text>
    </PressableScale>
  );

  return (
    <Animated.View
      entering={sheetIn}
      exiting={sheetOut}
      accessibilityViewIsModal
      accessibilityLiveRegion="assertive"
      style={[styles.sheet, { backgroundColor: t.color.surface, borderColor: t.color.ball, shadowColor: '#0F1115', shadowOpacity: t.isDark ? 0 : 0.14, shadowRadius: 28, shadowOffset: { width: 0, height: 12 }, elevation: 10 }]}
    >
      <Text style={t.type.label}>Point over · {detected.rallyEstimate}-shot rally{detected.hadFault ? ' · 2nd serve' : ''}</Text>
      <Text style={[t.type.title, { marginVertical: 8 }]}>Who won it?</Text>
      <View style={styles.row}>
        {choice('me')}
        {choice('opp')}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Not a point, dismiss" onPress={onDismiss} style={[styles.dismiss, { minHeight: t.minTouch }]}>
        <Text style={{ fontFamily: t.fonts.bodyMedium, color: t.color.textMuted }}>Not a point</Text>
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
