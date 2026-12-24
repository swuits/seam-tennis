import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { buzz } from '@/lib/feedback';
import { useTheme } from '@/theme';
import { fadeIn, fadeOut } from '@/theme/motion';
import { FramingState } from './useFraming';

/** One instruction at a time over the camera picture, until the framing is right. */
export function FramingBadge({ state }: { state: FramingState }) {
  const t = useTheme();
  const { framing, settled, knocked } = state;
  const good = settled || framing.issue === null;

  useEffect(() => {
    if (settled) buzz('point');
    else if (knocked) buzz('warning');
  }, [settled, knocked]);

  const text = settled ? 'Whole court in view' : knocked && !good ? `The phone moved. ${framing.text}` : framing.text;
  return (
    <Animated.View entering={fadeIn} exiting={fadeOut} pointerEvents="none" style={styles.wrap}>
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={text} style={styles.pill} testID="framing">
        <View style={[styles.dot, { backgroundColor: good ? t.color.ball : '#FFFFFF' }]} />
        <Text style={[t.fonts.bodyBold, styles.text]}>{text}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 10, right: 10, bottom: 10, alignItems: 'center' },
  // Over live video, so fixed colours: dark enough to read on any court.
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.72)', paddingHorizontal: 14, paddingVertical: 8, maxWidth: '100%' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { color: '#FFFFFF', fontSize: 13, flexShrink: 1 },
});
