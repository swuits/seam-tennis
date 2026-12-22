import { Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { useTheme } from '@/theme';

interface Option<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

/** Single-choice segmented control, exposed to screen readers as a radio group. */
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
  return (
    <View style={{ marginBottom: t.space.md }}>
      <Text style={[t.type.label, { marginBottom: 8 }]} nativeID={`seg-${label}`}>
        {label}
      </Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.segment, { backgroundColor: t.color.surfaceAlt }]}>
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
              style={({ focused }: { pressed: boolean; focused?: boolean }) => [
                styles.segItem,
                {
                  minHeight: t.minTouch - 4,
                  backgroundColor: selected ? t.color.primary : 'transparent',
                  borderWidth: focused ? 2 : 0,
                  borderColor: t.color.focus,
                },
              ]}
            >
              <Text style={{ fontFamily: t.fonts.bodyBold, fontSize: 15, color: selected ? t.color.onPrimary : t.color.text }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ToggleRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  const t = useTheme();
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
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={[styles.track, { backgroundColor: value ? t.color.me : t.color.border }]}
      >
        <View style={[styles.thumb, { backgroundColor: t.color.surface, transform: [{ translateX: value ? 20 : 0 }] }]} />
      </View>
    </Pressable>
  );
}

export function Field({ label, error, ...input }: TextInputProps & { label: string; error?: string }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: t.space.md }}>
      <Text style={[t.type.label, { marginBottom: 6 }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.color.textMuted}
        {...input}
        style={[
          styles.input,
          {
            minHeight: t.minTouch,
            color: t.color.text,
            backgroundColor: t.color.surface,
            borderColor: error ? t.color.danger : t.color.border,
            fontFamily: t.fonts.body,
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
    <Pressable
      accessibilityRole="button"
      aria-pressed={Boolean(selected)}
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.chip,
        {
          minHeight: Math.max(40, t.minTouch - 8),
          backgroundColor: selected ? t.color.primary : t.color.surface,
          borderColor: selected ? t.color.primary : t.color.border,
        },
      ]}
    >
      <Text style={{ fontFamily: t.fonts.bodyMedium, fontSize: 14, color: selected ? t.color.onPrimary : t.color.text }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', borderRadius: 999, padding: 4, gap: 4 },
  segItem: { flex: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  toggle: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  input: { borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, fontSize: 16 },
  track: { width: 48, height: 28, borderRadius: 14, padding: 3 },
  thumb: { width: 22, height: 22, borderRadius: 11 },
  chip: { borderRadius: 999, borderWidth: 1.5, paddingHorizontal: 14, justifyContent: 'center', marginRight: 8, marginBottom: 8 },
});
