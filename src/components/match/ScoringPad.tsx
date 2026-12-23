import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PointOutcome, ServeResult, Side } from '@/domain/types';
import { PressableScale } from '@/components/ui/PressableScale';
import { useTheme } from '@/theme';

export interface PointDetails {
  serve?: ServeResult;
  outcome?: PointOutcome;
}

interface Props {
  names: { me: string; opp: string };
  server: Side;
  disabled?: boolean;
  detailed: boolean;
  onPoint: (winner: Side, details: PointDetails) => void;
  onUndo: () => void;
  canUndo: boolean;
}

const OUTCOMES: { value: PointOutcome; label: string }[] = [
  { value: 'ace', label: 'Ace' },
  { value: 'winner', label: 'Winner' },
  { value: 'forcedError', label: 'Forced err' },
  { value: 'unforcedError', label: 'Unforced err' },
  { value: 'doubleFault', label: 'Double fault' },
];

/**
 * Two huge buttons: "My point" / "Their point". With detailed tagging on, a second
 * row captures serve (1st/2nd) and how the point ended, without blocking quick taps.
 */
export function ScoringPad({ names, server, disabled, detailed, onPoint, onUndo, canUndo }: Props) {
  const t = useTheme();
  const [serve, setServe] = useState<ServeResult>('first');
  const [outcome, setOutcome] = useState<PointOutcome | undefined>();
  const height = 96 * t.touchScale;

  const commit = (winner: Side): void => {
    const derivedOutcome = outcome;
    const derivedServe: ServeResult | undefined = !detailed ? undefined : derivedOutcome === 'doubleFault' ? 'double' : serve;
    onPoint(winner, detailed ? { serve: derivedServe, outcome: derivedOutcome } : {});
    setServe('first');
    setOutcome(undefined);
  };

  const big = (side: Side) => {
    const mine = side === 'me';
    const bg = mine ? t.color.primary : t.color.surface;
    const fg = mine ? t.color.onPrimary : t.color.text;
    const lip = mine ? (t.isDark ? '#9EA3AB' : '#000000') : t.color.hairline;
    const label = mine ? 'My point' : `${names.opp}'s point`;
    const serving = server === side;
    return (
      <View style={styles.bigWrap}>
        {!t.isHighContrast ? <View pointerEvents="none" style={[styles.lip, { backgroundColor: lip, height }]} /> : null}
        <PressableScale
          testID={mine ? 'point-me' : 'point-opp'}
          pressScale={0.97}
          accessibilityRole="button"
          accessibilityLabel={mine ? `Point to ${names.me}` : `Point to ${names.opp}`}
          accessibilityHint={serving ? 'Serving' : undefined}
          disabled={disabled}
          onPress={() => commit(side)}
          style={[
            styles.big,
            { height, backgroundColor: bg, opacity: disabled ? 0.4 : 1, borderColor: mine ? bg : t.color.hairline, borderWidth: mine && !t.isHighContrast ? 0 : 1.5 },
          ]}
        >
          <View style={[styles.dot, { backgroundColor: mine ? t.color.me : t.color.opp }]} />
          <Text style={{ color: fg, fontFamily: t.fonts.display, fontSize: 21 * Math.min(t.touchScale, 1.25), letterSpacing: -0.3 }} numberOfLines={1} adjustsFontSizeToFit>
            {label}
          </Text>
          {serving ? (
            <View style={styles.serveRow}>
              <View style={[styles.ball, { backgroundColor: t.color.ball, borderColor: mine ? 'transparent' : t.color.text }]} />
              <Text style={{ color: fg, fontFamily: t.fonts.bodyMedium, fontSize: 12, opacity: 0.8 }}>serving</Text>
            </View>
          ) : null}
        </PressableScale>
      </View>
    );
  };

  const chip = (selected: boolean, label: string, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.chip,
        { minHeight: Math.max(40, t.minTouch - 8), backgroundColor: selected ? t.color.selected : t.color.surface, borderColor: selected ? t.color.selected : t.color.border },
      ]}
    >
      <Text style={{ fontFamily: t.fonts.bodyBold, fontSize: 13, color: selected ? t.color.onSelected : t.color.text }}>{label}</Text>
    </Pressable>
  );

  return (
    <View>
      {detailed ? (
        <View style={{ marginBottom: 10 }}>
          <View accessibilityRole="radiogroup" accessibilityLabel="Serve" style={styles.chips}>
            {chip(serve === 'first', '1st serve in', () => setServe('first'))}
            {chip(serve === 'second', '2nd serve', () => setServe('second'))}
          </View>
          <View accessibilityRole="radiogroup" accessibilityLabel="How the point ended" style={styles.chips}>
            {OUTCOMES.map((o) => chip(outcome === o.value, o.label, () => setOutcome(outcome === o.value ? undefined : o.value)))}
          </View>
        </View>
      ) : null}
      <View style={styles.row}>
        {big('me')}
        {big('opp')}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Undo last point"
        disabled={!canUndo}
        onPress={onUndo}
        style={[styles.undo, { minHeight: t.minTouch, opacity: canUndo ? 1 : 0.4 }]}
      >
        <Text style={{ fontFamily: t.fonts.bodyBold, color: t.color.textMuted, fontSize: 14 }}>↶  Undo last point</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  bigWrap: { flex: 1, paddingBottom: 4 },
  lip: { position: 'absolute', left: 0, right: 0, top: 4, borderRadius: 30 },
  big: { borderRadius: 30, alignItems: 'center', justifyContent: 'center', padding: 10, gap: 4 },
  dot: { position: 'absolute', top: 14, left: 16, width: 8, height: 8, borderRadius: 4 },
  serveRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ball: { width: 9, height: 9, borderRadius: 5, borderWidth: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  chip: { borderRadius: 999, borderWidth: 1.5, paddingHorizontal: 12, justifyContent: 'center' },
  undo: { alignItems: 'center', justifyContent: 'center', marginTop: 6 },
});
