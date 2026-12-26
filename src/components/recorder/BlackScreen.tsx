/**
 * Covers the match screen in black while filming goes on underneath. The first tap only wakes the
 * screen: it can never score a point or end the match by accident.
 */
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme';

/** Show how to get back for a moment, then nothing but a faint dot. */
const HINT_MS = 4000;
/** Move the dot now and then, so two hours in one spot can't mark the display. */
const MOVE_MS = 30_000;
const SPOTS = [0.5, 0.3, 0.7, 0.4, 0.6];

export function BlackScreen({ onWake }: { onWake: () => void }) {
  const t = useTheme();
  const [hint, setHint] = useState(true);
  const [spot, setSpot] = useState(0);

  useEffect(() => {
    const hide = setTimeout(() => setHint(false), HINT_MS);
    const move = setInterval(() => setSpot((n) => (n + 1) % SPOTS.length), MOVE_MS);
    return () => {
      clearTimeout(hide);
      clearInterval(move);
    };
  }, []);

  return (
    <Pressable
      testID="black-screen"
      accessibilityRole="button"
      accessibilityLabel="Still recording. The screen is black to save battery. Tap to wake it."
      accessibilityViewIsModal
      onPress={onWake}
      style={styles.cover}
    >
      <StatusBar hidden />
      {hint ? (
        <View style={styles.hint}>
          <Text style={[t.fonts.bodyBold, styles.title]}>Still recording</Text>
          <Text style={[t.fonts.bodyMedium, styles.text]}>Tap anywhere to wake the screen. Don’t press the side button: that stops the camera.</Text>
        </View>
      ) : (
        <View style={[styles.dot, { left: `${SPOTS[spot] * 100}%` }]} />
      )}
    </Pressable>
  );
}

// Fixed colours: pure black switches the pixels off, whatever the theme.
const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  hint: { alignItems: 'center', gap: 6, paddingHorizontal: 40, maxWidth: 420 },
  title: { color: '#FFFFFF', fontSize: 18 },
  text: { color: '#B5B8BD', fontSize: 14, textAlign: 'center' },
  dot: { position: 'absolute', bottom: 40, width: 6, height: 6, borderRadius: 3, backgroundColor: '#7A1D15' },
});
