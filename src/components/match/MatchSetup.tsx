/** Shared pieces of the "new match" and "import a match" forms. */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Chip, Segmented, ToggleRow } from '@/components/ui/Controls';
import { Preset, PRESETS } from '@/domain/formatPresets';
import { Surface, SURFACES } from '@/domain/lore';
import { FinalSetRule } from '@/domain/types';
import { useTheme } from '@/theme';

export function SurfacePicker({ value, onChange }: { value: Surface | undefined; onChange: (s: Surface | undefined) => void }) {
  const t = useTheme();
  return (
    <>
      <View accessibilityRole="radiogroup" accessibilityLabel="Court surface" style={styles.surfaces}>
        {(['hard', 'clay', 'grass', 'indoor'] as Surface[]).map((k) => {
          const on = value === k;
          return (
            <Pressable
              key={k}
              testID={`surface-${k}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              aria-checked={on}
              accessibilityLabel={`${SURFACES[k].label}. ${SURFACES[k].note}`}
              onPress={() => onChange(on ? undefined : k)}
              style={[styles.surface, { minHeight: t.minTouch + 28, borderColor: on ? t.color.text : t.color.hairline, backgroundColor: t.color.surface, borderWidth: on ? 2 : 1 }]}
            >
              <View style={[styles.swatch, { backgroundColor: SURFACES[k].color }]}>
                <View style={styles.swatchLine} />
              </View>
              <Text style={[t.type.bodyStrong, { fontSize: 14 }]}>{SURFACES[k].label}</Text>
            </Pressable>
          );
        })}
      </View>
      {value ? <Text style={[t.type.small, { marginTop: 8, ...t.fonts.quote, fontSize: 16 }]}>{SURFACES[value].note}</Text> : null}
    </>
  );
}

export function FormatPicker({
  preset,
  onPreset,
  noAd,
  onNoAd,
  finalSet,
  onFinalSet,
}: {
  preset: Preset;
  onPreset: (p: Preset) => void;
  noAd: boolean;
  onNoAd: (v: boolean) => void;
  finalSet: FinalSetRule;
  onFinalSet: (v: FinalSetRule) => void;
}) {
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {(Object.keys(PRESETS) as Preset[]).map((p) => (
          <Chip key={p} label={PRESETS[p].label} selected={preset === p} onPress={() => onPreset(p)} />
        ))}
      </View>
      <ToggleRow label="No-ad scoring" hint="Deciding point at deuce" value={noAd} onChange={onNoAd} />
      {PRESETS[preset].format.finalSet !== 'matchTiebreak' ? (
        <View style={{ marginTop: 14 }}>
          <Segmented<FinalSetRule>
            label="Deciding set"
            value={finalSet}
            onChange={onFinalSet}
            options={[
              { value: 'tiebreak', label: 'Tiebreak' },
              { value: 'advantage', label: 'Advantage' },
            ]}
          />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  surfaces: { flexDirection: 'row', gap: 8 },
  surface: { flex: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10 },
  swatch: { width: 34, height: 22, borderRadius: 5, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  swatchLine: { width: 2, height: '100%', backgroundColor: 'rgba(255,255,255,0.85)' },
});
