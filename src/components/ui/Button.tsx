import { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '@/theme';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'ball';

interface Props {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: ReactNode;
  hint?: string;
  disabled?: boolean;
  loading?: boolean;
  size?: 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Button({ label, onPress, variant = 'primary', icon, hint, disabled, loading, size = 'md', style, testID }: Props) {
  const t = useTheme();
  const palette: Record<Variant, { bg: string; fg: string; border: string }> = {
    primary: { bg: t.color.primary, fg: t.color.onPrimary, border: t.color.primary },
    secondary: { bg: t.color.surface, fg: t.color.text, border: t.color.border },
    ghost: { bg: 'transparent', fg: t.color.text, border: 'transparent' },
    danger: { bg: 'transparent', fg: t.color.danger, border: t.color.danger },
    ball: { bg: t.color.ball, fg: t.color.onBall, border: t.color.ball },
  };
  const c = palette[variant];
  const height = Math.max(t.minTouch, size === 'lg' ? 60 : 48);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed, focused }: { pressed: boolean; focused?: boolean }) => [
        styles.base,
        {
          minHeight: height,
          backgroundColor: c.bg,
          borderColor: focused ? t.color.focus : c.border,
          borderWidth: focused ? 3 : variant === 'secondary' || variant === 'danger' ? 1.5 : 0,
          opacity: disabled ? 0.45 : 1,
          transform: [{ scale: pressed && !t.reduceMotion ? 0.97 : 1 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={c.fg} />
      ) : (
        <View style={styles.row}>
          {icon}
          <Text
            style={{
              color: c.fg,
              fontFamily: t.fonts.bodyBold,
              fontSize: size === 'lg' ? 18 : 16,
              letterSpacing: 0.2,
            }}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: 999, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
