/**
 * Tactile button (after dqnamo's "Tactile Button" study): a shaped face sitting on a firm
 * lip. On touch-down the face sinks onto the lip, so the press is felt before release.
 *
 * Variants: `primary` (ink pill — the main action on any screen), `secondary` (white with a
 * hairline), `ghost`, `danger`, `ball` (optic yellow, used once per screen at most).
 */
import { ReactNode, useState } from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/theme';
import { springs } from '@/theme/motion';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'ball';

interface Props {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: ReactNode;
  hint?: string;
  disabled?: boolean;
  loading?: boolean;
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const LIP = 3;

export function Button({ label, onPress, variant = 'primary', icon, hint, disabled, loading, size = 'md', style, testID }: Props) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  const sink = useSharedValue(0);
  const palette: Record<Variant, { bg: string; fg: string; border: string; lip: string }> = {
    primary: { bg: t.color.primary, fg: t.color.onPrimary, border: t.color.primary, lip: t.isDark ? '#9EA3AB' : '#000000' },
    secondary: { bg: t.color.surface, fg: t.color.text, border: t.color.hairline, lip: t.color.hairline },
    ghost: { bg: 'transparent', fg: t.color.text, border: 'transparent', lip: 'transparent' },
    danger: { bg: t.color.surface, fg: t.color.danger, border: t.color.danger, lip: t.color.danger },
    ball: { bg: t.color.ball, fg: t.color.onBall, border: t.color.ball, lip: '#B5C91F' },
  };
  const c = palette[variant];
  const tactile = variant !== 'ghost' && !t.reduceMotion && !t.isHighContrast;
  const height = Math.max(t.minTouch, size === 'lg' ? 58 : size === 'sm' ? 40 : 50);
  const face = useAnimatedStyle(() => ({ transform: [{ translateY: sink.value * LIP }] }));
  const inactive = disabled || loading;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: Boolean(inactive), busy: Boolean(loading) }}
      disabled={inactive}
      onPress={onPress}
      onPressIn={() => {
        sink.set(withTiming(1, { duration: 70 }));
      }}
      onPressOut={() => {
        sink.set(withSpring(0, springs.snappy));
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      hitSlop={size === 'sm' ? 6 : 0}
      style={[{ minHeight: height + (tactile ? LIP : 0), opacity: inactive && !loading ? 0.45 : 1 }, style]}
    >
      {tactile ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.lip, { top: LIP, backgroundColor: c.lip }]} /> : null}
      <Animated.View
        style={[
          styles.face,
          {
            minHeight: height,
            paddingHorizontal: size === 'sm' ? 16 : 22,
            backgroundColor: c.bg,
            borderColor: focused ? t.color.focus : c.border,
            borderWidth: focused ? 2.5 : variant === 'secondary' || variant === 'danger' || t.isHighContrast ? 1 : 0,
          },
          tactile ? face : null,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={c.fg} />
        ) : (
          <View style={styles.row}>
            {icon}
            <Text style={{ color: c.fg, fontFamily: t.fonts.bodyBold, fontSize: size === 'lg' ? 17 : size === 'sm' ? 14 : 16, letterSpacing: -0.1 }}>{label}</Text>
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  face: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  lip: { borderRadius: 999 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
