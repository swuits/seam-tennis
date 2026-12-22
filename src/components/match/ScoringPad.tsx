import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PointOutcome, ServeResult, Side } from '@/domain/types';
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
    const bg = side === 'me' ? t.color.me : t.color.opp;
    const fg = side === 'me' ? t.color.onMe : t.color.onOpp;
    const label = side === 'me' ? 'My point' : `${names.opp}'s point`;
    return (
      <Pressable
        testID={side === 'me' ? 'point-me' : 'point-opp'}
        accessibilityRole="button"
        accessibilityLabel={side === 'me' ? `Point to ${names.me}` : `Point to ${names.opp}`}
        accessibilityHint={server === side ? 'Serving' : undefined}
        disabled={disabled}
        onPress={() => commit(side)}
        style={({ pressed, focused }: { pressed: boolean; focused?: boolean }) => [
          styles.big,
          {
            height,
            backgroundColor: bg,
            opacity: disabled ? 0.4 : 1,
            borderWidth: focused ? 4 : 0,
            borderColor: t.color.focus,
            transform: [{ scale: pressed && !t.reduceMotion ? 0.97 : 1 }],
          },
        ]}
      >
        <Text style={{ color: fg, fontFamily: t.fonts.display, fontSize: 22 * Math.min(t.touchScale, 1.25) }}>{label}</Text>
        {server === side ? <Text style={{ color: fg, fontFamily: t.fonts.bodyMedium, fontSize: 13, opacity: 0.85 }}>serving</Text> : null}
      </Pressable>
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
        { minHeight: Math.max(40, t.minTouch - 8), backgroundColor: selected ? t.color.ball : t.color.surface, borderColor: selected ? t.color.ball : t.color.border },
      ]}
    >
      <Text style={{ fontFamily: t.fonts.bodyBold, fontSize: 13, color: selected ? t.color.onBall : t.color.text }}>{label}</Text>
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
        <Text style={{ fontFamily: t.fonts.bodyBold, color: t.color.text, fontSize: 15 }}>↶  Undo last point</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  big: { flex: 1, borderRadius: 24, alignItems: 'center', justifyContent: 'center', padding: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  chip: { borderRadius: 999, borderWidth: 1.5, paddingHorizontal: 12, justifyContent: 'center' },
  undo: { alignItems: 'center', justifyContent: 'center', marginTop: 6 },
});
