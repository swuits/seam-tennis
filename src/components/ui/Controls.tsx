import { useEffect, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTheme } from '@/theme';
import { springs } from '@/theme/motion';
import { PressableScale } from './PressableScale';

interface Option<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

const SEG_PAD = 4;

/**
 * Single-choice segmented control (a radio group for screen readers). The selection
 * pill slides between options with a critically damped spring, like iOS.
 */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const segW = width > 0 ? (width - SEG_PAD * 2) / options.length : 0;
  const x = useSharedValue(0);

  useEffect(() => {
    x.value = withSpring(index * segW, springs.snappy);
  }, [index, segW, x]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View style={{ marginBottom: t.space.md }}>
      <Text style={[t.type.label, { marginBottom: 8 }]}>{label}</Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={[styles.segment, { backgroundColor: t.color.surfaceAlt }]}
      >
        {segW > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.pill, { width: segW, backgroundColor: t.color.selected, top: SEG_PAD, bottom: SEG_PAD, left: SEG_PAD }, pill]}
          />
        ) : null}
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={String(o.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              aria-checked={selected}
              accessibilityLabel={o.label}
              accessibilityHint={o.hint}
              onPress={() => onChange(o.value)}
              style={[styles.segItem, { minHeight: t.minTouch - 4 }]}
            >
              <Text numberOfLines={1} style={{ ...t.fonts.bodyBold, fontSize: 15, color: selected ? t.color.onSelected : t.color.text }}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Toggle row: the whole row is one switch; the drawn track springs between states. */
export function ToggleRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  const t = useTheme();
  const p = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    p.value = withSpring(value ? 1 : 0, springs.snappy);
  }, [value, p]);
  const off = t.color.border;
  const on = t.color.primary;
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(p.value, [0, 1], [off, on]) }));
  // The knob always contrasts with its track: dark and high-contrast tracks turn light when on.
  const knobOff = t.isHighContrast ? t.color.bg : '#FFFFFF';
  const knobOn = t.color.onPrimary;
  const thumb = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(p.value, [0, 1], [knobOff, knobOn]), transform: [{ translateX: p.value * 20 }] }));

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      aria-checked={value}
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={() => onChange(!value)}
      style={[styles.toggle, { minHeight: t.minTouch + 8, borderBottomColor: t.color.border }]}
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={t.type.bodyStrong}>{label}</Text>
        {hint ? <Text style={t.type.small}>{hint}</Text> : null}
      </View>
      {/* Drawn track instead of a nested native Switch: one control, one label, one state. */}
      <Animated.View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.track, track]}>
        <Animated.View style={[styles.thumb, thumb]} />
      </Animated.View>
    </Pressable>
  );
}

export function Field({ label, error, ...input }: TextInputProps & { label: string; error?: string }) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: t.space.md }}>
      <Text style={[t.type.label, { marginBottom: 6 }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.color.textMuted}
        {...input}
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[
          styles.input,
          {
            minHeight: t.minTouch + 4,
            color: t.color.text,
            backgroundColor: focused ? t.color.surface : t.color.surfaceAlt,
            borderColor: error ? t.color.danger : focused ? t.color.text : 'transparent',
            ...t.fonts.body,
          },
        ]}
      />
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[t.type.small, { color: t.color.danger, marginTop: 4 }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      aria-pressed={Boolean(selected)}
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.chip,
        {
          minHeight: Math.max(40, t.minTouch - 8),
          backgroundColor: selected ? t.color.selected : t.color.surface,
          borderColor: selected ? t.color.selected : t.color.border,
        },
      ]}
    >
      <Text style={{ ...t.fonts.bodyMedium, fontSize: 14, color: selected ? t.color.onSelected : t.color.text }}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', borderRadius: 999, padding: SEG_PAD },
  pill: { position: 'absolute', borderRadius: 999 },
  segItem: { flex: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  toggle: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 10 },
  input: { borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, fontSize: 16 },
  track: { width: 50, height: 30, borderRadius: 15, padding: 3 },
  thumb: { width: 24, height: 24, borderRadius: 12, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  chip: { borderRadius: 999, borderWidth: 1.5, paddingHorizontal: 14, justifyContent: 'center', marginRight: 8, marginBottom: 8 },
});
