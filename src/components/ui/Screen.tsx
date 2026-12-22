import { ReactNode } from 'react';
import { ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';

interface Props {
  children: ReactNode;
  scroll?: boolean;
  /** Large editorial title at the top of the screen. */
  title?: string;
  eyebrow?: string;
  right?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
}

export function Screen({ children, scroll = true, title, eyebrow, right, contentStyle, edges = ['top', 'left', 'right'] }: Props) {
  const t = useTheme();
  const header = title ? (
    <View style={styles.header}>
      <View style={{ flex: 1 }}>
        {eyebrow ? <Text style={[t.type.label, { marginBottom: 4 }]}>{eyebrow}</Text> : null}
        <Text accessibilityRole="header" style={t.type.hero}>
          {title}
        </Text>
      </View>
      {right}
    </View>
  ) : null;
  const inner = (
    <View style={[styles.content, contentStyle]}>
      {header}
      {children}
    </View>
  );
  return (
    <SafeAreaView edges={edges} style={[styles.fill, { backgroundColor: t.color.bg }]}>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {inner}
        </ScrollView>
      ) : (
        inner
      )}
    </SafeAreaView>
  );
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: t.space.xl }}>
      <View style={styles.sectionHead}>
        <Text accessibilityRole="header" style={t.type.label}>
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

export function Card({ children, style, tone = 'surface' }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: 'surface' | 'alt' | 'ink' }) {
  const t = useTheme();
  const bg = tone === 'ink' ? t.color.ink : tone === 'alt' ? t.color.surfaceAlt : t.color.surface;
  return (
    <View
      style={[
        {
          backgroundColor: bg,
          borderRadius: t.radius.lg,
          padding: t.space.md,
          borderWidth: t.isHighContrast ? 1.5 : 0,
          borderColor: t.color.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flexGrow: 1 },
  content: { flex: 1, paddingHorizontal: 20, paddingBottom: 40, width: '100%', maxWidth: 760, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingTop: 16, paddingBottom: 8, gap: 12 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
});
