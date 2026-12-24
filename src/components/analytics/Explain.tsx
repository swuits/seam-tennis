/** Any number or heading that opens its own explanation: tap to see what it means and how it's worked out. */
import { ReactNode, useState } from 'react';
import { Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { GLOSSARY, MetricId } from '@/domain/analytics/glossary';
import { useTheme } from '@/theme';

/** The explanation itself. */
export function Explanation({ metric }: { metric: MetricId }) {
  const t = useTheme();
  const { what, how } = GLOSSARY[metric];
  return (
    <View accessibilityLiveRegion="polite" style={[styles.note, { backgroundColor: t.color.surfaceAlt }]}>
      <Text style={[t.type.small, { color: t.color.text }]}>{what}</Text>
      <Text style={[t.type.small, { marginTop: 4 }]}>{how}</Text>
    </View>
  );
}

/** Wraps a row so the whole row is the target. `label` is what a screen reader says for the row. */
export function ExplainRow({ metric, label, children, style }: { metric: MetricId; label: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Explains this number"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => setOpen((o) => !o)}
        style={{ minHeight: t.minTouch, justifyContent: 'center' }}
      >
        {children}
      </Pressable>
      {open ? <Explanation metric={metric} /> : null}
    </View>
  );
}

/** "How is this worked out?" link for a whole card or chart. */
export function ExplainLink({ metric }: { metric: MetricId }) {
  const t = useTheme();
  const { name } = GLOSSARY[metric];
  return (
    <ExplainRow metric={metric} label={`About ${name.toLowerCase()}`}>
      <Text style={[t.type.small, { textDecorationLine: 'underline' }]}>About {name.toLowerCase()}</Text>
    </ExplainRow>
  );
}

const styles = StyleSheet.create({ note: { borderRadius: 14, padding: 12, marginBottom: 10 } });
