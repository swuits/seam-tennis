/**
 * The Seam mark as a ball you can turn. At any whole turn it is pixel-for-pixel the flat
 * SeamMark, so it can take over from the logo (or hand back to it) without a cut.
 * The path is recomputed on the UI thread each frame; nothing re-renders in React.
 */
import { StyleSheet, View } from 'react-native';
import Animated, { SharedValue, useAnimatedProps } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { dotAt, SEAM_LOOP, seamPath } from '@/domain/ballGeometry';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** The spin axis leans a little, like a ball with side and top spin. */
const AXIS = 1.2;
/** The ball's edge sits 4% inside the mark's box. */
const INSET = 0.04;

export function SeamBall({ size, angle, ball = '#E1F53E', ink = '#0F1115', dot = '#D12A1B' }: { size: number; angle: SharedValue<number>; ball?: string; ink?: string; dot?: string }) {
  const seam = useAnimatedProps(() => ({ d: seamPath(SEAM_LOOP, angle.value, AXIS) }));
  const record = useAnimatedProps(() => dotAt(angle.value, AXIS));
  const edge = size * INSET;
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <View style={[styles.ball, { inset: edge, borderRadius: size / 2, backgroundColor: ball }]}>
        <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute', left: -edge, top: -edge }}>
          <AnimatedPath animatedProps={seam} stroke={ink} strokeWidth={7.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <AnimatedCircle animatedProps={record} fill={dot} />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ ball: { position: 'absolute', overflow: 'hidden' } });
