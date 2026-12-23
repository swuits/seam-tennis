/**
 * Hold to confirm (after dqnamo's "Hold to Confirm"): a deliberate action that fills while
 * held and fires when full. Releasing early drains it. Used for irreversible actions such as
 * ending a match, where a stray tap from a sweaty hand would hurt.
 *
 * Accessibility: screen-reader users can't "hold", so the default accessibility action
 * (double-tap) confirms immediately; the hint says so.
 */
import { useRef } from 'react';
import { Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/theme';
import { buzz } from '@/lib/feedback';

interface Props {
  label: string;
  /** Spoken name if it should differ from the visible label. */
  a11yLabel?: string;
  onConfirm: () => void;
  holdMs?: number;
  tone?: 'ink' | 'danger';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function HoldButton({ label, a11yLabel, onConfirm, holdMs = 900, tone = 'ink', style, testID }: Props) {
  const t = useTheme();
  const fill = useSharedValue(0);
  const fired = useRef(false);
  const fg = tone === 'danger' ? t.color.danger : t.color.text;
  const fillColor = tone === 'danger' ? t.color.danger : t.color.primary;
  const onFill = tone === 'danger' ? '#FFFFFF' : t.color.onPrimary;

  const confirm = () => {
    if (fired.current) return;
    fired.current = true;
    buzz('game');
    onConfirm();
  };

  const bar = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));
  const overlayText = useAnimatedStyle(() => ({ opacity: fill.value > 0.02 ? 1 : 0 }));

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel ?? label}
      accessibilityHint="Press and hold to confirm. With a screen reader, double-tap confirms."
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={confirm}
      onPressIn={() => {
        fired.current = false;
        buzz('select');
        fill.set(
          withTiming(1, { duration: holdMs, easing: Easing.linear }, (done) => {
            if (done) runOnJS(confirm)();
          }),
        );
      }}
      onPressOut={() => {
        if (fired.current) return;
        cancelAnimation(fill);
        fill.set(withTiming(0, { duration: 220 }));
      }}
      style={[styles.base, { minHeight: t.minTouch, borderColor: fillColor, backgroundColor: t.color.surface }, style]}
    >
      <Text style={[styles.label, { color: fg, fontFamily: t.fonts.bodyBold }]}>{label}</Text>
      <Animated.View pointerEvents="none" style={[styles.fill, { backgroundColor: fillColor }, bar]}>
        <View style={styles.fillInner} />
      </Animated.View>
      <Animated.Text pointerEvents="none" style={[styles.label, styles.over, { color: onFill, fontFamily: t.fonts.bodyBold }, overlayText]}>
        Keep holding…
      </Animated.Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: 999, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: 20 },
  label: { fontSize: 15, letterSpacing: -0.1 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  fillInner: { flex: 1 },
  over: { position: 'absolute' },
});
