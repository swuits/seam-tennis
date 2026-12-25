/**
 * How things arrive: a spring from a small offset, with a fade.
 *
 * Reanimated's `entering` builders are not used for this. On the web, any of them with custom
 * starting values (`withInitialValues`, `Keyframe`) is pinned with `position: absolute` a few
 * seconds after it ends, so the content below slides up over it.
 */
import { ComponentProps, useEffect } from 'react';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/theme';
import { Arrival, arrivals } from '@/theme/motion';

type Props = ComponentProps<typeof Animated.View> & { arrival?: Arrival };

export function Enter({ arrival = arrivals.up(), style, ...rest }: Props) {
  const { reduceMotion } = useTheme();
  const { x = 0, y = 0, rotate = 0, delay = 0, spring } = arrival;
  const p = useSharedValue(0);
  useEffect(() => {
    // The fade is kept with Reduce Motion on; only the travel goes.
    const arrive = reduceMotion ? withTiming(1, { duration: 180, reduceMotion: ReduceMotion.Never }) : withSpring(1, { ...spring, reduceMotion: ReduceMotion.Never });
    p.set(withDelay(delay, arrive, ReduceMotion.Never));
    // An arrival happens once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const moving = useAnimatedStyle(() => {
    const left = reduceMotion ? 0 : 1 - p.value;
    return { opacity: Math.min(1, p.value * 1.25), transform: [{ translateX: x * left }, { translateY: y * left }, { rotate: `${rotate * left}deg` }] };
  });
  return <Animated.View {...rest} style={[style, moving]} />;
}
